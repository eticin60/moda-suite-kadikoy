import React, { useEffect, useState } from 'react';

// Saat kendi içinde tiklar: eskiden saniyede bir bütün yönetim paneli (16 bin satır) yeniden çiziliyordu.
export const LiveClock = React.memo(function LiveClock({ part = 'time', seconds = true }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), part === 'date' ? 30000 : seconds ? 1000 : 10000);
    return () => clearInterval(t);
  }, [part, seconds]);
  if (part === 'date') return <>{now.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', weekday: 'long' })}</>;
  return <>{now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) })}</>;
});

// Üstte tam ekran kutu (oda detayı, yeni rezervasyon…) açıkken arkadaki sekme yeniden çizilmez;
// kutuda yazarken/tıklarken donma olmaz. Kutu kapanınca arka plan güncel veriyle bir kez çizilir.
export class FreezeWhile extends React.Component {
  shouldComponentUpdate(next) { return !next.frozen || next.tabKey !== this.props.tabKey; }

  render() { return this.props.render(); }
}
