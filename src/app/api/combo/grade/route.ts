import { NextResponse } from "next/server";
import { cleanLeg, gradeLeg, type ComboLeg } from "@/lib/props/combo";
import { getDataset } from "@/lib/props/store";

// POST /api/combo/grade  { legs: ComboLeg[] }  ->  { grades: LegGrade[] } (same order)
// Grades each leg from the box scores already loaded: the player's first game on or after the leg's date.
export async function POST(req: Request) {
  let legs: unknown[];
  try {
    legs = (await req.json())?.legs;
    if (!Array.isArray(legs) || legs.length > 400) throw new Error("bad");
  } catch {
    return NextResponse.json({ ok: false, message: "That request couldn't be read." }, { status: 400 });
  }
  const ds = getDataset([]);
  const grades = legs.map((x) => {
    const leg = cleanLeg(x) as ComboLeg | null;
    if (!leg) return { status: "pending", note: "Unreadable leg" };
    return gradeLeg(leg.sport === "NFL" ? ds.nfl.logRows : ds.nba.logRows, leg);
  });
  return NextResponse.json({ ok: true, grades }, { headers: { "Cache-Control": "no-store" } });
}
