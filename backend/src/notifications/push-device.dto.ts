import { IsIn, IsString, Length } from "class-validator";

export class PushDeviceDto {
  @IsString()
  @Length(20, 4096)
  token!: string;

  @IsIn(["android", "ios"])
  platform!: string;
}
