import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { TripsModule } from "../trips/trips.module";
import { AssistantController } from "./assistant.controller";
import { AssistantService } from "./assistant.service";

@Module({
  imports: [AuthModule, TripsModule],
  controllers: [AssistantController],
  providers: [AssistantService],
})
export class AssistantModule {}