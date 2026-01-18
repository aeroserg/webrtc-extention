import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ headers?: Record<string, string> }>();
    const authHeader = request.headers?.authorization || '';

    if (!authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing Bearer token');
    }

    // TODO: Replace with real JWT verification.
    (request as any).user = { token: authHeader.slice('Bearer '.length) };
    return true;
  }
}
