import type { StatusTone } from '#components/status-tone';

/**
 * How one opportunity stage looks everywhere it appears: the list's status
 * badge, the board's column marker and card stripe, and the record preview.
 * The stage stays written out as text beside the colour, never colour alone.
 */
export interface OpportunityStageVisual {
  readonly tone: StatusTone;
  /** A background utility for the small stage marker and the card's top stripe. */
  readonly accent: string;
}

// The accent series is independent of the theme's primary colour so stages stay
// distinguishable from each other, and from the close-date warning, in both
// colour schemes.
export const OPPORTUNITY_STAGE_VISUALS: Readonly<
  Record<string, OpportunityStageVisual>
> = {
  new: { tone: 'info', accent: 'bg-muted-foreground/60' },
  qualified: { tone: 'info', accent: 'bg-chart-1' },
  proposal: { tone: 'warning', accent: 'bg-chart-4' },
  negotiation: { tone: 'warning', accent: 'bg-chart-3' },
  won: { tone: 'success', accent: 'bg-chart-2' },
  lost: { tone: 'neutral', accent: 'bg-chart-5' },
};

const FALLBACK: OpportunityStageVisual = {
  tone: 'neutral',
  accent: 'bg-muted-foreground/60',
};

/** The visual for a stage; an unknown stage stays neutral rather than uncoloured. */
export function opportunityStageVisual(stage: string): OpportunityStageVisual {
  return OPPORTUNITY_STAGE_VISUALS[stage] ?? FALLBACK;
}
