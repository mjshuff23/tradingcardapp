import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { AuthenticatedRequest } from "../auth/authenticated-request.type";
import { DEFAULT_LOCAL_USER } from "../common/catalog-normalization.util";
import { hostedDemoOrigin } from "../common/runtime";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class HostedScanGuard implements CanActivate {
  private uploads: number[] = [];
  constructor(private readonly db: PrismaService) {}

  async canActivate(context: ExecutionContext) {
    if (!hostedDemoOrigin()) return true;
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const id = request.params.scanId;
    if (request.currentUser?.id === DEFAULT_LOCAL_USER.id) {
      // Saved cards are shared. A pending review belongs to the uploading session.
      const session = await this.db.session.findUnique({
        where: { sessionToken: request.sessionToken },
        select: { id: true },
      });
      if (!session) throw new NotFoundException("Session expired.");
      request.demoSessionId = session.id;
      if (id !== undefined) {
        const scanId = Number(id);
        if (
          !Number.isInteger(scanId) ||
          scanId < 1 ||
          scanId > 2147483647 ||
          !(await this.db.scanJob.findFirst({
            where: {
              id: scanId,
              demoSessionId: session.id,
              userId: DEFAULT_LOCAL_USER.id,
            },
            select: { id: true },
          }))
        )
          throw new NotFoundException("Scan not found.");
      }
    }
    // Check before multer buffers photos. Bound CPU use across accounts per replica.
    if (request.method === "POST" && id === undefined) {
      const now = Date.now();
      this.uploads = this.uploads.filter((at) => now - at < 3600000);
      if (
        this.uploads.length >= 60 ||
        this.uploads.filter((at) => now - at < 60000).length >= 6
      )
        throw new HttpException(
          "Scanner busy. Please try again later.",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      this.uploads.push(now);
    }
    return true;
  }
}
