import { Injectable, Logger } from "@nestjs/common";
import { NotificationAudience, UserRole, type AppNotification } from "@prisma/client";
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import type { JwtPayload } from "../common/decorators/current-user";
import { PrismaService } from "../prisma/prisma.service";
import type { PushDeviceDto } from "./push-device.dto";
import { companyAllowsPush, pushText, userAllowsPush } from "./push-message";

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const TIMEOUT_MS = 10_000;
/** Must match the channel the app creates (src/lib/native/push-notifications.ts). */
const CHANNEL_ID = "rootk_alerts";

/** Sends system notifications to phones through Firebase, even when the app is closed. */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly account = this.loadAccount();
  private access: { token: string; expiresAt: number } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async register(user: JwtPayload, body: PushDeviceDto) {
    // "View as" must not redirect that employee's alerts to the admin's phone.
    if (user.impersonatorId) return { registered: false };
    const data = { userId: user.sub, platform: body.platform };
    await this.prisma.pushDevice.upsert({
      where: { token: body.token },
      create: { token: body.token, ...data },
      update: data,
    });
    return { registered: true };
  }

  async remove(userId: string, token: string) {
    await this.prisma.pushDevice.deleteMany({ where: { token, userId } });
    return { removed: true };
  }

  async deliver(row: AppNotification): Promise<void> {
    if (!this.account) return;
    try {
      const settings = await this.prisma.companySettings.findUnique({
        where: { companyId: row.companyId },
      });
      if (!companyAllowsPush(settings?.notifications, row)) return;

      const devices = await this.prisma.pushDevice.findMany({
        where: { user: this.recipients(row) },
        include: { user: { include: { preferences: true } } },
      });
      await Promise.all(
        devices.map(async ({ token, user }) => {
          if (!userAllowsPush(user.preferences?.notifications, row.category)) return;
          const text = pushText(row, user.preferences?.language ?? "ar");
          if (text) await this.send(token, text, row);
        })
      );
    } catch (error) {
      this.logger.warn(`Push for notification ${row.id} failed: ${String(error)}`);
    }
  }

  /** Same visibility as the in-app bell, minus the person who did the action. */
  private recipients(row: AppNotification) {
    const base = { companyId: row.companyId, isActive: true, deletedAt: null };
    const notActor = row.actorId ? { not: row.actorId } : {};
    if (row.recipientIds.length > 0) {
      return { ...base, id: { in: row.recipientIds, ...notActor } };
    }
    if (row.audience === NotificationAudience.all) return { ...base, id: notActor };
    return {
      ...base,
      id: notActor,
      role:
        row.audience === NotificationAudience.admin
          ? UserRole.admin
          : { not: UserRole.admin },
    };
  }

  private async send(
    token: string,
    text: { title: string; body: string },
    row: AppNotification
  ): Promise<void> {
    const res = await fetch(
      `https://fcm.googleapis.com/v1/projects/${this.account!.project_id}/messages:send`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await this.accessToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: {
            token,
            notification: text,
            data: {
              notificationId: row.id,
              category: row.category,
              href: row.href ?? "",
              entityType: row.entityType ?? "",
              entityId: row.entityId ?? "",
            },
            android: { priority: "HIGH", notification: { channel_id: CHANNEL_ID } },
            apns: { payload: { aps: { sound: "default" } } },
          },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }
    );
    if (res.ok) return;
    const reason = await res.text();
    // The app was removed from that phone.
    if (res.status === 404 && reason.includes("UNREGISTERED")) {
      await this.prisma.pushDevice.deleteMany({ where: { token } });
      return;
    }
    this.logger.warn(`Firebase refused a push (${res.status}): ${reason.slice(0, 300)}`);
  }

  private async accessToken(): Promise<string> {
    if (this.access && this.access.expiresAt > Date.now()) return this.access.token;
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
      iss: this.account!.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    })}`;
    const signature = createSign("RSA-SHA256")
      .update(unsigned)
      .sign(this.account!.private_key, "base64url");
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${unsigned}.${signature}`,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Google sign-in failed (${res.status})`);
    const json = (await res.json()) as { access_token: string; expires_in: number };
    this.access = {
      token: json.access_token,
      expiresAt: Date.now() + (json.expires_in - 300) * 1000,
    };
    return json.access_token;
  }

  private loadAccount(): ServiceAccount | null {
    const file = process.env.FIREBASE_SERVICE_ACCOUNT_FILE?.trim();
    if (!file) return null;
    try {
      return JSON.parse(readFileSync(file, "utf8")) as ServiceAccount;
    } catch (error) {
      new Logger(PushService.name).error(`Push is off, cannot read ${file}: ${String(error)}`);
      return null;
    }
  }
}
