import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

export type Journey = {
  progress: number; sit: number; seat: number; velocity: number; lastMove: number;
  waveDue: false | number; waved?: boolean; onShelf: boolean;
};

export function mountJourney(stage: HTMLElement, layer: HTMLElement, journey: Journey, reduced: boolean, setOnScreen: (visible: boolean) => void) {
  const hero = stage.closest('.hero');
  const work = document.querySelector<HTMLElement>('#work')!;
  const workSeat = work.querySelector<HTMLElement>('.work-seat')!;
  const turntableLedge = work.querySelector<HTMLElement>('.turntable .top')!;
  const standLedge = work.querySelector<HTMLElement>('.stand .top')!;
  const heading = document.querySelector<HTMLElement>('#info')!;
  const contact = document.querySelector<HTMLElement>('.info nav')!;
  const rail = document.querySelector<HTMLElement>('.seat-rail')!;
  const stickySeat = rail.firstElementChild as HTMLElement;
  const arrival = document.querySelector<HTMLElement>('.arrival-seat')!;
  const finalSeat = contact.querySelector<HTMLElement>('.contact-seat')!;
  const shelf = workSeat.closest('.shelf');
  const seatEase = gsap.parseEase('back.out(1.4)');
  const pose = { position: 0, shrink: 0, sit: 0, seat: 0 };
  const mix = gsap.utils.interpolate;
  let lastScroll = scrollY;
  let lastTime = performance.now();
  let contactSince: number | null = null;

  function place() {
    const wide = rail.offsetWidth > 0;
    const bounds = contact.getBoundingClientRect();
    const origin = stage.getBoundingClientRect();
    const first = (wide ? stickySeat : arrival).getBoundingClientRect();
    const last = finalSeat.getBoundingClientRect();
    const gap = last.top - first.bottom - innerHeight;
    const atContact = !wide && gap >= 0 && first.bottom + gap / 2 <= 0;
    const infoSeat = atContact ? last : first;
    const marker = workSeat.getBoundingClientRect();
    const secondLedge = (shelf?.clientWidth ?? Infinity) - 48 < 700 ? standLedge : turntableLedge;
    const remaining = (secondLedge || work).getBoundingClientRect().bottom - 8 - innerHeight * 0.4;
    const arrivalDistance = wide
      ? rail.getBoundingClientRect().top - (innerHeight - stickySeat.offsetHeight) / 2
      : first.top - innerHeight * 0.4;
    const distance = Math.max(1, arrivalDistance - remaining);
    const toInfo = reduced ? Number(heading.getBoundingClientRect().top <= innerHeight * 0.6) : gsap.utils.clamp(0, 1, -remaining / distance);
    const target = {
      left: mix(marker.left, infoSeat.left, toInfo),
      top: mix(marker.top + marker.height * 0.055, infoSeat.top, toInfo),
      width: mix(marker.width, infoSeat.width, toInfo),
      height: mix(marker.height, infoSeat.height, toInfo),
      bottom: infoSeat.bottom,
    };
    if (reduced) {
      const cut = Number(work.getBoundingClientRect().top <= innerHeight * 0.5);
      Object.assign(pose, { position: cut, shrink: cut, sit: toInfo, seat: toInfo });
    }
    const scale = mix(1, Math.min(target.height / origin.height, target.width / Math.min(origin.width, origin.height * 0.75)), pose.shrink);
    const cx = mix(origin.left + origin.width / 2, target.left + target.width / 2, pose.position);
    const cy = mix(origin.top + origin.height / 2, target.top + target.height / 2, pose.position);
    layer.style.width = origin.width + 'px';
    layer.style.height = origin.height + 'px';
    layer.style.transform = 'translate(' + (cx - origin.width * scale / 2) + 'px,' + (cy - origin.height * scale / 2) + 'px) scale(' + scale + ')';
    journey.onShelf = pose.position > 0.99 && toInfo === 0;
    journey.progress = pose.position;
    journey.sit = reduced ? pose.sit : gsap.utils.clamp(0, 1, 1 - (1 - toInfo) / 0.2);
    journey.seat = reduced ? pose.seat : seatEase(gsap.utils.clamp(0, 1, (toInfo - 0.85) / 0.15));
    const now = performance.now();
    if (scrollY !== lastScroll) {
      journey.velocity = (scrollY - lastScroll) * 1000 / Math.max(16, now - lastTime);
      lastTime = now;
      lastScroll = scrollY;
    }
    journey.lastMove = lastTime;
    const nearContact = !reduced && journey.sit === 1 && (wide || atContact)
      && bounds.bottom <= innerHeight + 1 && bounds.bottom > 0 && target.bottom > 0 && target.top < innerHeight;
    contactSince = nearContact ? contactSince ?? now : null;
    journey.waveDue = contactSince === null ? false : contactSince + 300;
  }

  layer.dataset.travelling = '';
  const timeline = gsap.timeline({ paused: true, onUpdate: place })
    .addLabel('leave-hero')
    .to(pose, { position: 1, duration: 1, ease: 'power2.inOut' }, 0)
    .to(pose, { shrink: 1, duration: 0.8, ease: 'power2.out' }, 0)
    .addLabel('arrive-work', 1);
  const trigger = reduced ? null : ScrollTrigger.create({
    trigger: hero, start: 'bottom 95%',
    end: () => work.getBoundingClientRect().top + scrollY,
    animation: timeline, scrub: 0.5, onRefresh: self => { timeline.progress(self.progress); place(); },
  });
  // The moving layer is the rendered scene. Its empty source slot and
  // destination markers can intersect the viewport while it is out of sight.
  const observer = new IntersectionObserver(entries => {
    setOnScreen(entries[entries.length - 1].isIntersecting);
  });
  observer.observe(layer);
  place();
  const resize = new ResizeObserver(() => { ScrollTrigger.refresh(); place(); });
  resize.observe(document.querySelector('.info')!);
  window.addEventListener('scroll', place, { passive: true });
  window.addEventListener('resize', place);
  return () => {
    window.removeEventListener('scroll', place);
    window.removeEventListener('resize', place);
    resize.disconnect();
    observer.disconnect();
    trigger?.kill();
    timeline.kill();
    delete layer.dataset.travelling;
    layer.style.cssText = '';
  };
}
