import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { DEFAULT_LOCAL_USER } from "../common/catalog-normalization.util";
import { AuthService } from "./auth.service";
import { AUTH_COOKIE_NAME } from "./auth.constants";
import { AuthenticatedRequest } from "./authenticated-request.type";

export const AllowDemo = Reflector.createDecorator<boolean>();

@Injectable()
export class RequireSessionGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const sessionToken = request.cookies?.[AUTH_COOKIE_NAME];
    request.sessionToken = sessionToken ?? null;

    if (!sessionToken) {
      throw new UnauthorizedException("Sign in required.");
    }

    const user = await this.authService.findUserBySessionToken(sessionToken);
    if (!user) {
      throw new UnauthorizedException("Session expired. Please sign in again.");
    }

    if (
      user.id === DEFAULT_LOCAL_USER.id &&
      !this.reflector.getAllAndOverride(AllowDemo, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      throw new ForbiddenException("Demo sessions can only add scans.");
    }
    request.currentUser = user;
    return true;
  }
}
