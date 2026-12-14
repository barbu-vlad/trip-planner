import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { FlightsPollController } from "./flights.controller";
import { FlightPollerService } from "./flights.service";

@Module({
  imports: [AuthModule],
  controllers: [FlightsPollController],
  providers: [FlightPollerService],
  exports: [FlightPollerService],
})
export class FlightsModule {}