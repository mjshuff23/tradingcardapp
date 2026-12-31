import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { ScanStatus } from "../../prisma/client";

export class ValidationHintDto {
  @ApiProperty()
  source!: string;

  @ApiPropertyOptional()
  provider?: string;

  @ApiProperty()
  url!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty()
  score!: number;

  @ApiPropertyOptional({ nullable: true })
  imageUrl?: string | null;
}

export class ScanCandidateDto {
  @ApiProperty({ nullable: true })
  catalogImageUrl!: string | null;

  @ApiProperty()
  id!: number;

  @ApiProperty()
  name!: string;

  @ApiProperty({ nullable: true })
  set!: string | null;

  @ApiProperty({ nullable: true })
  setName!: string | null;

  @ApiProperty({ nullable: true })
  legacySetText!: string | null;

  @ApiProperty({ nullable: true })
  brand!: string | null;

  @ApiProperty({ nullable: true })
  year!: number | null;

  @ApiProperty({ nullable: true })
  season!: string | null;

  @ApiProperty({ nullable: true })
  cardNumber!: string | null;

  @ApiProperty({ nullable: true })
  player!: string | null;

  @ApiProperty({ nullable: true })
  variant!: string | null;

  @ApiProperty({ nullable: true })
  sport!: string | null;

  @ApiProperty()
  score!: number;

  @ApiProperty({ nullable: true })
  validationScore!: number | null;

  @ApiProperty({ type: [ValidationHintDto], nullable: true })
  sourceHints!: ValidationHintDto[] | null;

  @ApiPropertyOptional({ type: Object, nullable: true })
  diagnostics?: Record<string, unknown> | null;

  @ApiProperty()
  chosen!: boolean;
}

export class ScanDiscoveryDto {
  @ApiProperty({ enum: ["tavily", "google_vision"], isArray: true })
  providers!: string[];
  @ApiProperty()
  query!: string;
  @ApiProperty({ type: [String] })
  cardNumbers!: string[];
  @ApiPropertyOptional()
  copyrightYear?: number;
}

export class ScanResponseDto {
  @ApiPropertyOptional({ type: ScanDiscoveryDto })
  discovery?: ScanDiscoveryDto;

  @ApiProperty()
  id!: number;

  @ApiProperty({ enum: ScanStatus })
  status!: ScanStatus;

  @ApiProperty({ nullable: true })
  sourceFilename!: string | null;

  @ApiProperty({ nullable: true })
  ocrText!: string | null;

  @ApiProperty({ nullable: true })
  error!: string | null;

  @ApiPropertyOptional({ type: Object, nullable: true })
  diagnostics?: Record<string, unknown> | null;

  @ApiProperty({ nullable: true })
  frontImageUrl!: string | null;

  @ApiProperty({ nullable: true })
  backImageUrl!: string | null;

  @ApiProperty({ type: [ScanCandidateDto] })
  candidates!: ScanCandidateDto[];
}

export class CreateScanResponseDto {
  @ApiProperty()
  scanId!: number;

  @ApiProperty({ enum: ScanStatus })
  status!: ScanStatus;
}

export class ConfirmScanResponseDto {
  @ApiProperty()
  id!: number;
}
