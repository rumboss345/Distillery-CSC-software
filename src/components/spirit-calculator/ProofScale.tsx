import { abvFromProof } from '../../services/spirit-gauging';

export function ProofScale({
  proof,
  label = 'True proof at 60 °F',
}: {
  proof: number | null;
  label?: string;
}) {
  const clamped = proof != null && Number.isFinite(proof) ? Math.min(200, Math.max(0, proof)) : null;
  const pct = clamped != null ? (clamped / 200) * 100 : 0;
  const abv = clamped != null ? abvFromProof(clamped) : null;

  return (
    <div className="spirit-proof-scale" aria-hidden={clamped == null}>
      <p className="spirit-proof-scale-label">{label}</p>
      {clamped != null ? (
        <>
          <div className="spirit-proof-hero">
            <span className="spirit-proof-hero-proof">{clamped.toFixed(1)}</span>
            <span className="spirit-proof-hero-unit">proof</span>
          </div>
          <p className="spirit-proof-hero-abv">{abv!.toFixed(2)}% ABV</p>
        </>
      ) : (
        <p className="spirit-proof-scale-empty">Enter a hydrometer reading to see the scale.</p>
      )}
      <div className="spirit-proof-scale-track">
        <div className="spirit-proof-scale-rail" />
        {clamped != null && (
          <div
            className="spirit-proof-scale-marker"
            style={{ left: `${pct}%` }}
            title={`${clamped.toFixed(1)} proof`}
          />
        )}
        <div className="spirit-proof-scale-ticks">
          <span>0</span>
          <span>50</span>
          <span>100</span>
          <span>150</span>
          <span>200</span>
        </div>
      </div>
    </div>
  );
}