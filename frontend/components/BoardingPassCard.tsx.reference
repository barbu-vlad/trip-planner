"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { TRIP_ICONS } from "@/lib/icons";

export interface FlightCardProps {
  flightNumber: string;
  originCode: string;
  destCode: string;
  originName: string;
  destName: string;
  departureTime: string;
  arrivalTime: string;
  duration: string;
  bookingRef: string;
  passengers: number;
  status: "CONFIRMED" | "DRAFT";
  baggageNote?: string;
}

export function BoardingPassCard(props: FlightCardProps) {
  const isConfirmed = props.status === "CONFIRMED";

  return (
    <article className="relative overflow-hidden rounded-2xl bg-surface border border-border/80 shadow-sm hover:shadow-md transition-shadow border-l-4 border-l-flight">
      <div className="grid grid-cols-1 sm:grid-cols-12">
        {/* Left Ticket Stub */}
        <div className="sm:col-span-8 p-4 sm:p-5 flex flex-col justify-between gap-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-foreground/60">
            Flight {props.flightNumber}
          </div>

          <div className="flex items-center gap-2.5 font-mono text-2xl font-bold tracking-tight text-foreground tabular-nums">
            <span>{props.originCode}</span>
            <FontAwesomeIcon
              icon={TRIP_ICONS.arrowRight}
              className="text-sm text-flight/80"
            />
            <span>{props.destCode}</span>
          </div>

          <p className="text-sm text-foreground/75 truncate">
            {props.originName} &rarr; {props.destName}
          </p>

          <div className="text-xs font-mono text-foreground/65 tabular-nums">
            Dep {props.departureTime} &bull; Arr {props.arrivalTime} ({props.duration})
          </div>
        </div>

        {/* Right Ticket Stub with Perforated Cutout Divider */}
        <div className="sm:col-span-4 boarding-pass-divider p-4 sm:p-5 flex flex-col justify-between gap-3 bg-surface-secondary/25">
          <div className="flex justify-start sm:justify-end">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${
                isConfirmed
                  ? "bg-accent-soft text-accent"
                  : "bg-surface-secondary text-foreground/70"
              }`}
            >
              {isConfirmed && (
                <FontAwesomeIcon icon={TRIP_ICONS.confirmed} className="text-[10px]" />
              )}
              {props.status}
            </span>
          </div>

          <div className="space-y-1.5 text-xs text-foreground/75 sm:text-right">
            <div>
              Booking ref:{" "}
              <span className="font-mono font-semibold text-foreground">
                {props.bookingRef}
              </span>
            </div>
            <div className="flex items-center sm:justify-end gap-1.5">
              <FontAwesomeIcon icon={TRIP_ICONS.users} className="text-foreground/50" />
              <span>Passengers: {props.passengers}</span>
            </div>
            {props.baggageNote && (
              <div className="flex items-center sm:justify-end gap-1.5">
                <FontAwesomeIcon icon={TRIP_ICONS.baggage} className="text-foreground/50" />
                <span>{props.baggageNote}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
