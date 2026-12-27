import { prisma } from '../config/db.js';
import {
  buildFallbackCommentary,
  generateDeliveryCommentary,
} from '../services/ai/commentaryService.js';
import { CommittedBallEvent } from '../services/simulator/matchEngine.js';
import { wsHub } from '../websocket/wsHub.js';

const MAX_QUEUE_SIZE = 40;
const MAX_CONCURRENCY = 2;

class BoundedCommentaryQueue {
  private readonly queue: CommittedBallEvent[] = [];
  private activeWorkers = 0;

  public enqueue(event: CommittedBallEvent): void {
    if (this.queue.length >= MAX_QUEUE_SIZE) {
      // Backpressure protection: avoid unbounded AI calls; emit deterministic fallback directly
      const fallbackText = buildFallbackCommentary(event);
      void this.persistAndBroadcast(event, fallbackText, 'FALLBACK');
      return;
    }

    this.queue.push(event);
    this.drain();
  }

  private drain(): void {
    while (this.activeWorkers < MAX_CONCURRENCY && this.queue.length > 0) {
      const nextEvent = this.queue.shift();
      if (!nextEvent) break;
      this.activeWorkers += 1;
      void this.processEvent(nextEvent).finally(() => {
        this.activeWorkers -= 1;
        this.drain();
      });
    }
  }

  private async processEvent(event: CommittedBallEvent): Promise<void> {
    try {
      // Conserve daily Gemini quota when nobody is watching the background demo stream
      if (event.matchId === 'demo' && wsHub.getClientCount('demo') === 0) {
        const fallbackText = buildFallbackCommentary(event);
        await this.persistAndBroadcast(event, fallbackText, 'FALLBACK');
        return;
      }

      const generated = await generateDeliveryCommentary(event);
      await this.persistAndBroadcast(event, generated.text, generated.source);
    } catch (err) {
      console.error('[CommentaryQueue] Job failed:', err);
    }
  }

  private async persistAndBroadcast(
    event: CommittedBallEvent,
    text: string,
    source: 'AI' | 'FALLBACK',
  ): Promise<void> {
    try {
      const saved = await prisma.commentary.upsert({
        where: { ballId: event.id },
        update: {
          text,
          source,
          status: 'COMPLETED',
        },
        create: {
          ballId: event.id,
          text,
          source,
          status: 'COMPLETED',
        },
      });

      wsHub.broadcastToMatch(event.matchId, {
        type: 'commentary',
        seq: event.seq,
        ballId: event.id,
        matchId: event.matchId,
        text: saved.text,
        source: saved.source === 'AI' ? 'ai' : 'fallback',
        createdAt: saved.createdAt.toISOString(),
      });
    } catch (err) {
      console.error('[CommentaryQueue] Persist/broadcast error:', err);
    }
  }

  public getQueueDepth(): number {
    return this.queue.length;
  }
}

export const commentaryQueue = new BoundedCommentaryQueue();
