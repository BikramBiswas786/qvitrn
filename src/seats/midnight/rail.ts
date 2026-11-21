/** Person 1 browser client. It can only reach /api/rail/midnight (the Midnight desk). */
export { sealOnMidnight, verifyMidnightSeal, midnightStatementFor, type MidnightSealInput, type MidnightSealResult } from "@/seats/midnight/lib/desk-client";
