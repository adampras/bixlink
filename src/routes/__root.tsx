import { SovereignIntro, SovereignScope } from '@/components/SovereignLux';
import { SurpriseQuiz } from '@/components/SurpriseQuiz';
import { BixCallHost } from '@/components/BixCall';
import { BixtokMiniHost } from '@/components/BixtokMiniHost';
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import installIcon from '@/assets/fox-icon-180.png.asset.json';
import splashArtwork from '@/assets/bixcoin-reactor-splash.jpg.asset.json';
import { reportLovableError } from "../lib/lovable-error-reporting";
import { AppSplash } from "../components/AppSplash";
import { AppUpdateNotice } from "../components/AppUpdateNotice";
import { PullToRefresh } from "../components/PullToRefresh";
import { InteractionComfort } from '../components/InteractionComfort';
import { FoxChat } from "../components/FoxChat";
import { SupportFloat } from "../components/SupportFloat";
import { PowerSaver } from "../components/PowerSaver";
import { NativeFeel } from "../components/NativeFeel";
import { ContentGuard } from "../components/ContentGuard";
import { I18nProvider } from "../lib/i18n";
import { Toaster } from "@/components/ui/sonner";
import { isStalePageError, recoverStalePage } from '../lib/stale-page-recovery';
import { usePageErrorRecovery } from '@/hooks/use-page-error-recovery';
import { Button } from '@/components/ui/button';
import { AdminWithdrawAlertHost } from '@/components/AdminWithdrawAlerts';

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const retry = usePageErrorRecovery(error, reset);
  const chunk = isStalePageError(error);
  useEffect(() => {
    if (recoverStalePage(error)) return;
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error, chunk]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button onClick={() => void retry()}>
            Try again
          </Button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, maximum-scale=1, minimum-scale=1, user-scalable=no, viewport-fit=cover" },
      { name: "theme-color", content: "#020203" },
      
      
      { name: "author", content: "BIXLINK" },
      { property: "og:site_name", content: "BIXLINK" },
      
      
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preload", as: "image", href: splashArtwork.url },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Cinzel:wght@700;800;900&family=DM+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&family=JetBrains+Mono:wght@500;600;700&family=Manrope:wght@400;500;600;700;800&family=Sora:wght@600;700;800&family=Urbanist:wght@500;600;700;800&family=Epilogue:wght@400;500;600&display=swap" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const wallet = useRouterState({ select: state => state.location.pathname === '/sovereign-wallet' });
  return (
    <html lang="en" data-polish="on" data-sov="on" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: "try{var d=document.documentElement,m=localStorage.getItem('bixlink-color-mode'),t=localStorage.getItem('bixlink-theme');d.dataset.colorMode=m==='light'?'light':'dark';if(t)d.dataset.presentationTheme=t;if(localStorage.getItem('bix-sov')==='off')d.dataset.sov='off'}catch(e){}try{var p=location.pathname,n=0;try{n=sessionStorage.getItem('bixlink-splash-seen')==='1'}catch(e){}if(d.dataset.sov!=='off'&&!((p==='/'||p==='/auth'||p==='/register')&&!n)&&!(p==='/call'||p.indexOf('/admin')===0||p==='/bixtok'||p==='/nft-marketplace')&&!matchMedia('(prefers-reduced-motion: reduce)').matches)d.dataset.sovIntro='on'}catch(e){}" }} />
        <HeadContent />
        <link rel="manifest" href={wallet ? '/sovereign.webmanifest' : '/manifest.webmanifest'} />
        <link rel="icon" type="image/png" href={wallet ? '/wallet-icons/wallet-192.png' : '/favicon.png'} />
        <link rel="apple-touch-icon" href={wallet ? '/wallet-icons/wallet-180.png' : installIcon.url} />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <AppSplash />
        <SovereignIntro />
        <AppUpdateNotice build={appCss} />
        <PullToRefresh />
        {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
        <PageTransition />
        <SovereignScope />
        <Outlet />
        <BixtokMiniHost />
        <FoxChat />
        <SupportFloat />
        <SurpriseQuiz />
        <BixCallHost />
        <AdminWithdrawAlertHost />
        <InteractionComfort />
        <PowerSaver />
        <NativeFeel />
        <ContentGuard />
        <Toaster position="top-center" />
      </I18nProvider>
    </QueryClientProvider>
  );
}

function PageTransition() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  return <div key={path} className="page-top-line" aria-hidden />;
}
