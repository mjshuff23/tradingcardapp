import { uploadLimits } from "../common/upload";
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  ConflictException,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { Response } from "express";
import { UploadedFile as UploadedImageFile } from "../common/uploaded-file.type";
import { User } from "../prisma/client";
import { CurrentUser } from "./current-user.decorator";
import { AUTH_COOKIE_NAME } from "./auth.constants";
import { AuthService } from "./auth.service";
import { AllowDemo, RequireSessionGuard } from "./require-session.guard";
import { SessionGuard } from "./session.guard";
import { AuthSessionDto } from "./dto/auth-session.dto";
import { LoginDto } from "./dto/login.dto";
import { SignupDto } from "./dto/signup.dto";

@ApiTags("Auth")
@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @UseGuards(SessionGuard)
  @Get("me")
  @ApiOkResponse({ type: AuthSessionDto })
  async me(@CurrentUser() user: User | null): Promise<AuthSessionDto> {
    return {
      demoLoginAvailable: !user && this.authService.demoLoginAvailable(),
      authenticated: Boolean(user),
      user: user ? this.authService.toAuthUserDto(user) : null,
    };
  }

  @Post("signup")
  @ApiCreatedResponse({ type: AuthSessionDto })
  @ApiBadRequestResponse({ description: "Validation failed." })
  @ApiConflictResponse({ description: "Email or username already exists." })
  async signup(
    @Body() dto: SignupDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSessionDto> {
    return this.startSession(await this.authService.signup(dto), response);
  }

  @UseGuards(SessionGuard)
  @Post("demo")
  @ApiCreatedResponse({ type: AuthSessionDto })
  @ApiConflictResponse({ description: "Already signed in." })
  @ApiNotFoundResponse({ description: "Local demo unavailable." })
  async demo(
    @Headers("origin") origin: string | undefined,
    @CurrentUser() current: User | null,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSessionDto> {
    if (current)
      throw new ConflictException("Already signed in. Refresh the page.");
    return this.startSession(
      await this.authService.demoLogin(origin),
      response,
    );
  }

  private async startSession(
    user: User,
    response: Response,
  ): Promise<AuthSessionDto> {
    const session = await this.authService.createSession(user.id);
    this.authService.writeSessionCookie(
      response,
      session.sessionToken,
      session.expiresAt,
    );

    return {
      authenticated: true,
      user: this.authService.toAuthUserDto(user),
    };
  }

  @Post("login")
  @ApiOkResponse({ type: AuthSessionDto })
  @ApiBadRequestResponse({ description: "Validation failed." })
  @ApiUnauthorizedResponse({ description: "Invalid email or password." })
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSessionDto> {
    return this.startSession(await this.authService.login(dto), response);
  }

  @UseGuards(RequireSessionGuard)
  @ApiCookieAuth()
  @AllowDemo(true)
  @Post("logout")
  @ApiOkResponse({ type: AuthSessionDto })
  async logout(
    @CurrentUser() _user: User,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSessionDto> {
    const currentCookie = response.req?.cookies?.[AUTH_COOKIE_NAME];
    if (currentCookie) {
      await this.authService.deleteSession(currentCookie);
    }
    this.authService.clearSessionCookie(response);

    return {
      demoLoginAvailable: this.authService.demoLoginAvailable(),
      authenticated: false,
      user: null,
    };
  }

  @UseGuards(RequireSessionGuard)
  @ApiCookieAuth()
  @Get("me/pfp")
  @ApiNotFoundResponse({ description: "Profile image not found." })
  async getProfileImage(@CurrentUser() user: User, @Res() response: Response) {
    const image = await this.authService.getProfileImage(user.id);
    response.setHeader("Content-Type", image.contentType);
    response.send(image.buffer);
  }

  @UseGuards(RequireSessionGuard)
  @ApiCookieAuth()
  @Post("me/pfp")
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      properties: {
        image: { type: "string", format: "binary" },
      },
      required: ["image"],
    },
  })
  @ApiOkResponse({ type: AuthSessionDto })
  @UseInterceptors(FileInterceptor("image", { limits: uploadLimits() }))
  async uploadProfileImage(
    @CurrentUser() user: User,
    @UploadedFile() file: UploadedImageFile | undefined,
  ): Promise<AuthSessionDto> {
    if (!file) {
      throw new BadRequestException("Profile image is required.");
    }

    const nextUser = await this.authService.uploadProfileImage(user.id, file);
    return {
      authenticated: true,
      user: nextUser,
    };
  }

  @UseGuards(RequireSessionGuard)
  @ApiCookieAuth()
  @Delete("me/pfp")
  @ApiOkResponse({ type: AuthSessionDto })
  async clearProfileImage(@CurrentUser() user: User): Promise<AuthSessionDto> {
    const nextUser = await this.authService.clearProfileImage(user.id);
    return {
      authenticated: true,
      user: nextUser,
    };
  }
}
