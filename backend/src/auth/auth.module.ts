import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { AdminGuard, AuthGuard, TripGuard } from "./auth.guards";

@Module({
  controllers: [AuthController],
  providers: [AuthService, AuthGuard, AdminGuard, TripGuard],
  exports: [AuthService, AuthGuard, AdminGuard, TripGuard],
})
export class AuthModule {}