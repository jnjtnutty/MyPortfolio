import '@fontsource-variable/bricolage-grotesque';
import '@fontsource/atkinson-hyperlegible/latin-400.css';
import './globals.css';

export const metadata = {
  metadataBase: process.env.SITE_URL ? new URL(process.env.SITE_URL) : undefined,
  title: 'Pattaraporn Punya · Android developer',
  description: 'Software engineer specializing in Android, with a background in robotics and VR.',
};

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
