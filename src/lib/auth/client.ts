"use client";

import { createAuthClient } from "better-auth/react";

/**
 * Browser client for RoomieFlow authentication.
 * Uses same-origin `/api/auth` endpoints so cookies stay first-party.
 */
export const authClient = createAuthClient();
