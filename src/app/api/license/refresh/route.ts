import { NextRequest } from "next/server";
import { handleIssue, licenseOptions } from "@/lib/licenseRoute";

/** A new licence for an install that is already active. */
export async function POST(request: NextRequest) {
  return handleIssue(request, false);
}

export const OPTIONS = licenseOptions;
