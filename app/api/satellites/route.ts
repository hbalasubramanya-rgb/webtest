import { getSatelliteSnapshot } from "@/lib/satellite-data";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const snapshot = await getSatelliteSnapshot();
  return Response.json(snapshot);
}
