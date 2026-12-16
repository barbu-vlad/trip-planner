import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { CostsModule } from "../costs/costs.module";
import { ShareAdminController, SharePublicController } from "./share.controller";
import { ShareService } from "./share.service";

@Module({
  imports: [AuthModule, CostsModule],
  controllers: [ShareAdminController, SharePublicController],
  providers: [ShareService],
})
export class ShareModule {}