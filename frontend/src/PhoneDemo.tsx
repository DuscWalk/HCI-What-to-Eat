import './phoneDemo.css';

export const PHONE_DEMO_FRAME = 'chopick-phone-demo';

export function PhoneDemo({ src }: { src: string }) {
  return (
    <main className="phone-demo-stage">
      <iframe className="phone-demo-screen" name={PHONE_DEMO_FRAME} src={src} title="筷选手机演示" />
    </main>
  );
}
