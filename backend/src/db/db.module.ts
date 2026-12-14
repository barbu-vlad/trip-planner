import { Global, Module } from "@nestjs/common";
import { AppConfigService } from "../config/app-config.service";
import { DbService } from "./db.service";

@Global()
@Module({
  providers: [AppConfigService, DbService],
  exports: [AppConfigService, DbService],
})
export class DbModule {}