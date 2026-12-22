import { NextRequest } from "next/server";
import { handleIssue, licenseOptions } from "@/lib/licenseRoute";

/** Registers this install for the signed-in account and answers with its
 * first licence (see src/lib/licenseService.ts). */
export async function POST(request: NextRequest) {
  return handleIssue(request, true);
}

export const OPTIONS = licenseOptions;
