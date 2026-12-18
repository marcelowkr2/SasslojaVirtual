import { Body, Controller, Get, Headers, Param, Post, UnauthorizedException } from "@nestjs/common";
import { z } from "zod";
import { IdentityService } from "./identity.service";

const RegisterSchema = z.object({
  email: z.email(),
  password: z.string().min(12).max(128),
  name: z.string().min(2).max(120),
  companyName: z.string().min(2).max(160).optional(),
});

const LoginSchema = z.object({
  email: z.email(),
  password: z.string().min(1).max(128),
  tenantId: z.uuid().optional(),
});

const ResetRequestSchema = z.object({ email: z.email() });
const ResetSchema = z.object({
  token: z.string().min(32).max(128),
  password: z.string().min(12).max(128),
});
const SuperadminBootstrapSchema = z.object({
  token: z.string().min(32).max(256),
});

@Controller()
export class IdentityController {
  constructor(private readonly service: IdentityService) {}

  @Get("/health")
  health() {
    return { status: "ok", service: "identity" };
  }

  @Post("/auth/register")
  register(@Body() body: unknown) {
    return this.service.register(RegisterSchema.parse(body));
  }

  @Post("/auth/login")
  login(@Body() body: unknown) {
    return this.service.login(LoginSchema.parse(body));
  }

  @Post("/auth/superadmin/bootstrap")
  bootstrapSuperadmin(
    @Body() body: unknown,
    @Headers("x-authenticated-user-id") userId: string,
  ) {
    if (!userId) throw new UnauthorizedException("Authenticated user is required");
    return this.service.bootstrapFirstSuperadmin(
      userId,
      SuperadminBootstrapSchema.parse(body).token,
    );
  }

  @Post("/auth/password-recovery")
  passwordRecovery(@Body() body: unknown) {
    return this.service.requestPasswordReset(ResetRequestSchema.parse(body).email);
  }

  @Post("/auth/password-reset")
  passwordReset(@Body() body: unknown) {
    const input = ResetSchema.parse(body);
    return this.service.resetPassword(input.token, input.password);
  }

  @Post("/sessions/:sessionId/revoke")
  revoke(
    @Param("sessionId") sessionId: string,
    @Headers("x-authenticated-user-id") userId: string,
  ) {
    if (!userId) throw new UnauthorizedException("Authenticated user is required");
    return this.service.revokeSession(sessionId, userId);
  }
}
