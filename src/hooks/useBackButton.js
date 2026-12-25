import { useEffect, useRef } from 'react';

// The phone's Back button closes what is on top instead of leaving the app. `closeTop` closes it and
// says whether more is still open, or null when nothing was. One spare history entry is kept while the camera is open.
export function useBackButton(active, closeTop) {
  const spare = useRef(window.history.state?.spare === true); // it outlives a reload
  const arm = () => {
    if (!spare.current) window.history.pushState({ spare: true }, '');
    spare.current = true;
  };
  useEffect(() => {
    if (active) arm();
  }, [active]);
  useEffect(() => {
    const onPop = () => {
      if (!spare.current) return;
      spare.current = false;
      const more = closeTop.current();
      if (more) arm();
      if (more == null) window.history.back();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [closeTop]);
}
