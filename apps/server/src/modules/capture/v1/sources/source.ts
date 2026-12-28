export interface CaptureSource<Input, Capabilities, Result> {
  readonly id: string;
  readonly rev: number;
  readonly acquire: (input: Input, capabilities: Capabilities) => Result;
}

interface Candidate<Input> {
  readonly id: string;
  readonly match: (input: Input) => number | null;
}

export const matchSource = <Input, Source extends Candidate<Input>>(
  candidates: readonly Source[],
  input: Input,
): Source => {
  let best = -Infinity;
  let winner: Source | undefined;
  let tiedWith: string | undefined;
  for (const candidate of candidates) {
    const score = candidate.match(input);
    if (score === null) continue;
    if (!Number.isFinite(score)) throw new Error(`Invalid match score for ${candidate.id}`);
    if (score > best) {
      best = score;
      winner = candidate;
      tiedWith = undefined;
    } else if (score === best) {
      tiedWith = candidate.id;
    }
  }
  if (winner === undefined) throw new Error("Missing capture source");
  if (tiedWith !== undefined) {
    throw new Error(`Ambiguous capture source at score ${best}: ${winner.id} and ${tiedWith}`);
  }
  return winner;
};
