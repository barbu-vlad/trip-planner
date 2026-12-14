import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import {
  AccommodationsController,
  ActivitiesController,
  FlightsCrudController,
  TransportsController,
} from "./costs.controller";
import { CostsService } from "./costs.service";

@Module({
  imports: [AuthModule],
  controllers: [
    AccommodationsController,
    FlightsCrudController,
    ActivitiesController,
    TransportsController,
  ],
  providers: [CostsService],
  exports: [CostsService],
})
export class CostsModule {}