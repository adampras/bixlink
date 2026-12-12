/** Six-cell PIN entry. One real input sits over the cells, so paste, autofill and the numeric keypad keep working; only digits are kept. */
export function PinCells({ label, value, onChange }: { label: string; value: string; onChange: (pin: string) => void }) {
  const active = Math.min(value.length, 5);
  return <label className="pin-cells">
    <span className="pin-cells__label">{label}</span>
    <span className="pin-cells__row">
      {Array.from({ length: 6 }, (_, i) => <i key={i} aria-hidden data-filled={i < value.length} data-active={i === active}/>)}
      <input className="pin-cells__input" type="password" inputMode="numeric" autoComplete="off" maxLength={6} aria-label={label} value={value} onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}/>
    </span>
  </label>;
}
