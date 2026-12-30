import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";

export class DiscoverScanDto {
  @ApiProperty({ enum: ["tavily", "google_vision"] })
  @IsIn(["tavily", "google_vision"])
  provider!: "tavily" | "google_vision";

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  query?: string;
}
