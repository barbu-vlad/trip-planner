import { Module } from "@nestjs/common";
import { CostsModule } from "../costs/costs.module";
import { TripsModule } from "../trips/trips.module";
import { McpService } from "./mcp.service";

@Module({
  imports: [CostsModule, TripsModule],
  providers: [McpService],
  exports: [McpService],
})
export class McpModule {}