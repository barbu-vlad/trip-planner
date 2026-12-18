import { Body, Controller, Get, Post, Query, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentUser, type AuthUser } from "../auth/auth.guards";
import { AssistantService, type ChatResult } from "./assistant.service";

/**
 * In-app booking assistant. POST /api/assistant/chat — the frontend sends
 * the user's message plus optional link text/images; the service asks
 * Claude (Haiku) to extract booking proposals. Nothing is persisted here —
 * the UI confirms each proposal and applies it through the normal CRUD API
 * (so membership/role checks and audit logging stay in one place).
 */
@Controller("assistant")
@UseGuards(AuthGuard)
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Post("chat")
  chat(@Body() body: any, @CurrentUser() user: AuthUser): Promise<ChatResult> {
    return this.assistant.chat(body || {}, user);
  }

  /**
   * GET /api/assistant/suggest-image?title=… — a verified Wikipedia/Wikimedia
   * photo for a named place, used to pre-fill image-less proposal cards so
   * users don't have to find and attach a photo themselves.
   */
  @Get("suggest-image")
  suggestImage(@Query("title") title: string, @Query("context") context?: string) {
    return this.assistant.suggestImage(title || "", context);
  }

  /**
   * GET /api/assistant/search-images?q=…&context=… — up to 6 verified travel
   * photos from Wikipedia & Wikimedia Commons for the inline photo picker.
   */
  @Get("search-images")
  searchImages(@Query("q") q: string, @Query("context") context?: string) {
    return this.assistant.searchImages(q || "", context);
  }
}