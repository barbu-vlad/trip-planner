import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { InvitesService } from "./invites.service";
import { InvitesAdminController, InvitesPublicController } from "./invites.controller";

@Module({
  imports: [AuthModule],
  controllers: [InvitesAdminController, InvitesPublicController],
  providers: [InvitesService],
  exports: [InvitesService],
})
export class InvitesModule {}
