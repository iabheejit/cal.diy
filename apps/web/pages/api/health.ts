import type { NextApiRequest, NextApiResponse } from "next";

// Liveness only: no database call, so a Postgres blip does not restart the web service.
export default function handler(_req: NextApiRequest, res: NextApiResponse): void {
  res.status(200).json({ status: "ok" });
}
