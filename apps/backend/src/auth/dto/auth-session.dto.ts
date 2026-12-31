import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { AuthUserDto } from "./auth-user.dto";

export class AuthSessionDto {
  @ApiPropertyOptional()
  demoLoginAvailable?: boolean;

  @ApiProperty()
  authenticated!: boolean;

  @ApiProperty({ type: AuthUserDto, nullable: true })
  user!: AuthUserDto | null;
}
