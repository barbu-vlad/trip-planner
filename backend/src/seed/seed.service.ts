import { Injectable, Logger } from "@nestjs/common";
import { DbService } from "../db/db.service";

/**
 * Seeds the founding Scotland trip when the database is empty.
 * Data is identical to the original seed.js (itinerary "Scotia 13–22 mai
 * 2027 — Actualizat", 12.12.2026).
 */
@Injectable()
export class SeedService {
  private readonly logger = new Logger("seed");

  constructor(private readonly db: DbService) {}

  async seedIfEmpty() {
    if (await this.db.isSeeded()) return;
    this.logger.log("Seeding database with Scotland trip data...");
    const { rows: tripRows } = await this.db.query(
      "SELECT id FROM trips WHERE slug = 'scotland'"
    );
    const tripId = tripRows[0]?.id ?? null;

    const accommodations = [
      {
        name: "Churchview",
        location: "Townhill, Dunfermline",
        address: "104 Main Street, Dunfermline, Fife",
        lat: 56.063, lng: -3.444,
        check_in: "2027-05-13", check_out: "2027-05-14", nights: 1,
        cost_ron: 780,
        booking_url: "https://www.booking.com/Share-s38OIx",
        image_url: "https://cf.bstatic.com/xdata/images/hotel/max1024x768/149256825.jpg?k=7be0a02eb512b877105990c6b07056392f9a89e739e29ec9694927ebce8efd94",
        notes: "First night after arrival, close to Edinburgh & Dunfermline.",
        sort_order: 1,
      },
      {
        name: "Loch Ness Highland Resort",
        location: "Fort Augustus",
        address: "Fort Augustus, Highland",
        lat: 57.1443, lng: -4.6816,
        check_in: "2027-05-14", check_out: "2027-05-16", nights: 2,
        cost_ron: 2564,
        booking_url: "https://www.booking.com/Share-RjsPAp",
        image_url: "https://cf.bstatic.com/xdata/images/hotel/max1024x768/779423629.jpg?k=bfb3134fff9273c64da4d5c5ee01b6f337b951dd0c4474691d1c0bf51c2705ad",
        notes: "Base for Loch Ness, Urquhart Castle & Caledonian Canal.",
        sort_order: 2,
      },
      {
        name: "The Chalet, Kildonan",
        location: "Isle of Skye",
        address: "Kildonan, Isle of Skye",
        lat: 57.233, lng: -6.24,
        check_in: "2027-05-16", check_out: "2027-05-19", nights: 3,
        cost_ron: 5970,
        booking_url: "https://www.booking.com/Share-b6cK3o",
        image_url: "https://cf.bstatic.com/xdata/images/hotel/max1024x768/885241964.jpg?k=8c479ac99b7d77159fe9c14d54b1e2778d906765389f756ff8a1b4c31926a203",
        notes: "North-west Skye, sunset views across Greshornish.",
        sort_order: 3,
      },
      {
        name: "Birchbrae Highland Lodges",
        location: "Onich, near Fort William",
        address: "Onich, Fort William, Highland",
        lat: 56.7205, lng: -5.3175,
        check_in: "2027-05-19", check_out: "2027-05-21", nights: 2,
        cost_ron: 4364,
        booking_url: "https://www.booking.com/Share-5ZyyFG",
        image_url: "https://cf.bstatic.com/xdata/images/hotel/max1024x768/359628015.jpg?k=a2e16a47571118b8fafe21b0788a382665102f142c966864719c3ad84feddcf5",
        notes: "Woodland lodges between Fort William (Ben Nevis) and Glencoe.",
        sort_order: 4,
      },
      {
        name: "Churchview",
        location: "Townhill, Dunfermline",
        address: "104 Main Street, Dunfermline, Fife",
        lat: 56.063, lng: -3.444,
        check_in: "2027-05-21", check_out: "2027-05-22", nights: 1,
        cost_ron: 780,
        booking_url: "https://www.booking.com/Share-s38OIx",
        image_url: "https://cf.bstatic.com/xdata/images/hotel/max1024x768/149256825.jpg?k=7be0a02eb512b877105990c6b07056392f9a89e739e29ec9694927ebce8efd94",
        notes: "Last night before the return flight.",
        sort_order: 5,
      },
    ];

    for (const a of accommodations) {
      await this.db.query(
        `INSERT INTO accommodations
          (name, location, address, lat, lng, check_in, check_out, nights, cost_ron, booking_url, image_url, notes, sort_order, trip_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [a.name, a.location, a.address, a.lat, a.lng, a.check_in, a.check_out, a.nights, a.cost_ron, a.booking_url, a.image_url ?? null, a.notes, a.sort_order, tripId]
      );
    }

    await this.db.query(
      `INSERT INTO flights (code, airline, booking_ref, route, flight_date, dep_time, arr_time, cost_ron, notes, sort_order, dep_sched, arr_sched, sched_manual, schedule_note, trip_id)
       VALUES
        ('FR838','Ryanair','D15NGF','Departure → Edinburgh (EDI)',$1,'-','-',$2,'Flight cost for 4 persons (total).',1,'2027-05-13 11:40','2027-05-13 13:25',TRUE,'Rescheduled per Ryanair notification (itinerary update 12.12.2026): 11:40 → 13:25. Times set manually; the poller will not overwrite them.',$5),
        ('FR5614','Ryanair','D15NGF','Edinburgh (EDI) → Return',$3,'-','-',$4,'Return flight, cost included in the 5920 RON booking total. Very early departure — no sights scheduled on 22 May.',2,'2027-05-22 06:20','2027-05-22 11:50',TRUE,'Rescheduled per Ryanair notification (itinerary update 12.12.2026): 06:20 → 11:50. Times set manually; the poller will not overwrite them.',$5)`,
      ["2027-05-13", 2960, "2027-05-22", 2960, tripId]
    );

    const activities = [
      // — joi 13 mai · Churchview (Townhill, Dunfermline)
      { title: "Edinburgh Airport (EDI) — arrival & car pickup", description: "FR838 lands 13:25. Car pickup requested for 15:00 on 13 May, then park & ride / tram into the centre; luggage stashed safely.", activity_date: "2027-05-13", lat: 55.95, lng: -3.3725, cost_ron: 0, category: "transport" },
      { title: "Edinburgh Old Town — Royal Mile & Victoria Street", description: "15:45–18:30. Royal Mile, Victoria Street, Grassmarket, Castle Esplanade. Castle interior only with a realistic slot; otherwise exterior. Forth Bridges only if time allows.", activity_date: "2027-05-13", lat: 55.9515, lng: -3.19, cost_ron: 0, category: "sight" },
      // — vineri 14 mai · Loch Ness Highland Resort (Fort Augustus)
      { title: "The Hermitage — Ossian's Hall & Black Linn Falls", description: "09:30–10:15. Short walk at Dunkeld, south bank of the Tay.", activity_date: "2027-05-14", lat: 56.5646, lng: -3.4262, cost_ron: 0, category: "nature" },
      { title: "G2 Zip Trek — Alvie Estate", description: "12:00–14:00 proposed slot — NOT confirmed. Taste and presentation at G2 first; quick lunch after.", activity_date: "2027-05-14", lat: 57.09, lng: -3.81, cost_ron: 0, category: "activity" },
      { title: "Loch an Eilein (Rothiemurchus)", description: "14:00–15:05. 30–40 min on the shore; move earlier or shorten if the resort check-in is strictly 17:00.", activity_date: "2027-05-14", lat: 57.1039, lng: -3.6549, cost_ron: 0, category: "nature" },
      // — sâmbătă 15 mai · Loch Ness Highland Resort
      { title: "Glen Affric — River Affric & Am Meallan", description: "09:50–11:10. Short 1–2 km walk with a belvedere, no full lake loop. Swap with the canoe session if the operator confirms mornings only. Plodda Falls is an alternative, not an addition.", activity_date: "2027-05-15", lat: 57.275, lng: -4.72, cost_ron: 0, category: "nature" },
      { title: "Canoe Loch Ness Explorer (IYE)", description: "14:00–16:30 proposed session — NOT confirmed. Briefing and check-in at the operator 12:40–13:40.", activity_date: "2027-05-15", lat: 57.1425, lng: -4.677, cost_ron: 0, category: "activity" },
      // — duminică 16 mai · The Chalet, Kildonan
      { title: "Eilean Donan Castle — exterior photos", description: "09:15–09:40. Photo stop on the way to Skye via Invermoriston and the A87.", activity_date: "2027-05-16", lat: 57.2663, lng: -5.5669, cost_ron: 0, category: "sight" },
      { title: "Dunvegan Castle & Gardens", description: "11:20–12:35. Visit per opening hours, after the drive via Skye Bridge, Sligachan and Dunvegan.", activity_date: "2027-05-16", lat: 57.4422, lng: -6.2283, cost_ron: 0, category: "sight" },
      { title: "Coral Beaches (Claigan) — picnic walk", description: "12:35–14:30. ~4 km coastal walk with a picnic.", activity_date: "2027-05-16", lat: 57.366, lng: -6.287, cost_ron: 0, category: "nature" },
      { title: "Neist Point — lighthouse & cliff walk", description: "14:30–17:30. ~3 km walk with steps and cliffs, weather permitting; then check-in at Kildonan and sunset at the lodge.", activity_date: "2027-05-16", lat: 57.2144, lng: -6.2872, cost_ron: 0, category: "nature" },
      // — luni 17 mai · The Chalet, Kildonan
      { title: "Old Man of Storr", description: "08:15–10:45. ~4–5 km. With Quiraing the same day this is the most demanding day on foot.", activity_date: "2027-05-17", lat: 57.2764, lng: -6.2537, cost_ron: 0, category: "nature" },
      { title: "Lealt Falls viewpoints", description: "10:45–11:30. Short stops and belvederes between Storr and Quiraing.", activity_date: "2027-05-17", lat: 57.2617, lng: -6.2356, cost_ron: 0, category: "nature" },
      { title: "Kilt Rock / Mealt Falls", description: "11:30–12:15. On the way to the Quiraing.", activity_date: "2027-05-17", lat: 57.3131, lng: -6.1936, cost_ron: 0, category: "nature" },
      { title: "Quiraing circuit", description: "12:15–16:00. ~6.5 km exposed circuit with picnic — only in good conditions; can be shortened in poor weather.", activity_date: "2027-05-17", lat: 57.3043, lng: -6.1808, cost_ron: 0, category: "nature" },
      { title: "Fairy Glen & Uig (optional)", description: "16:00–17:15. Optional — the first thing to drop if the day runs late.", activity_date: "2027-05-17", lat: 57.396, lng: -6.356, cost_ron: 0, category: "nature" },
      // — marți 18 mai · The Chalet, Kildonan
      { title: "Misty Isle boat — Loch Coruisk", description: "09:30–12:30 from Elgol — NOT confirmed; ~90 min ashore. If it moves to 12:30, swap with Fairy Pools. Talisker (with reservation) is the wet-weather alternative.", activity_date: "2027-05-18", lat: 57.1683, lng: -6.1344, cost_ron: 0, category: "activity" },
      { title: "Fairy Pools — main trail", description: "14:55–16:40. Main route after the boat, via Broadford and Sligachan.", activity_date: "2027-05-18", lat: 57.2543, lng: -6.0977, cost_ron: 0, category: "nature" },
      { title: "Sligachan Old Bridge", description: "16:40–17:35. Quick stop on the way back to Kildonan; prep for the ferry next morning.", activity_date: "2027-05-18", lat: 57.2764, lng: -6.2064, cost_ron: 0, category: "sight" },
      // — miercuri 19 mai · Birchbrae Highland Lodges (Onich)
      { title: "CalMac ferry — Armadale → Mallaig", description: "Wanted window 09:00–10:30 — NOT a confirmed sailing. Book car + 4 passengers; verify the summer 2027 timetable. Cancellation plan: Skye Bridge – A87 – Invergarry – Fort William.", activity_date: "2027-05-19", lat: 57.2017, lng: -6.3072, cost_ron: 0, category: "transport" },
      { title: "Glenfinnan Viaduct & Loch Shiel", description: "12:00–13:15. Jacobite viaduct; short Morar photo stop possible on the way.", activity_date: "2027-05-19", lat: 56.8726, lng: -5.4427, cost_ron: 0, category: "sight" },
      { title: "Steall Falls / Nevis Gorge", description: "15:15–17:30. ~3.5 km from the Upper Glen Nevis car park (~220 m D+); the cable bridge is not needed.", activity_date: "2027-05-19", lat: 56.7354, lng: -5.1331, cost_ron: 0, category: "nature" },
      // — joi 20 mai · Birchbrae Highland Lodges
      { title: "Canyoning — Inchree Falls", description: "09:30–12:30 proposed slot — NOT confirmed. Briefing at Inchree 08:30–09:15; bring a dry change and a bag for wet clothes.", activity_date: "2027-05-20", lat: 56.7028, lng: -5.1922, cost_ron: 0, category: "activity" },
      { title: "Lost Valley / Coire Gabhail (Three Sisters)", description: "14:20–17:20. ~4 km, rocky with scrambling — only if conditions are safe. Lighter option when tired: Glencoe Lochan. Do not move activities to 22 May.", activity_date: "2027-05-20", lat: 56.648, lng: -5.026, cost_ron: 0, category: "nature" },
      // — vineri 21 mai · Churchview (Townhill, Dunfermline)
      { title: "Via ferrata — Grey Mare's Tail (Kinlochleven)", description: "09:30–12:30 proposed slot — NOT confirmed. Operator briefing 08:00–09:15; keep a dry pair and hiking clothes for the afternoon.", activity_date: "2027-05-21", lat: 56.71, lng: -5.053, cost_ron: 0, category: "activity" },
      { title: "Glen Etive scenic drive", description: "14:00–15:45. Panoramic out-and-back; shorten it if the via ferrata runs late — not sleep.", activity_date: "2027-05-21", lat: 56.645, lng: -4.99, cost_ron: 0, category: "nature" },
      { title: "Rannoch Moor / Loch Tulla — photo stop", description: "15:45–16:15. Brief photo stop on the return via Tyndrum – Crianlarich – A84/M9; arrive Churchview by ~19:15 (check-in 15:00–00:00).", activity_date: "2027-05-21", lat: 56.55, lng: -4.9, cost_ron: 0, category: "sight" },
      // — sâmbătă 22 mai · no goal objectives — flight day
      { title: "Edinburgh Airport (EDI) — departure FR5614", description: "02:30 wake-up; 03:00–03:40 out-of-hours car return (refuel the evening before); 04:00 target at the terminal — Ryanair bag drop and security. FR5614 06:20 → OTP 11:50.", activity_date: "2027-05-22", lat: 55.95, lng: -3.3725, cost_ron: 0, category: "transport" },
    ];

    for (const act of activities) {
      await this.db.query(
        `INSERT INTO activities (title, description, activity_date, lat, lng, cost_ron, category, trip_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [act.title, act.description, act.activity_date, act.lat, act.lng, act.cost_ron, act.category, tripId]
      );
    }

    this.logger.log("Seed complete.");
  }
}