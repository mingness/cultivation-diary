/**
 * Routes and the session gate. Public screens (sign-in, forgot password) redirect away once signed
 * in; everything else needs a ready session, and a SYS_ADMIN without an authenticator sees only its setup.
 */
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import {
  Link,
  Navigate,
  Outlet,
  ScrollRestoration,
  createBrowserRouter,
  useLocation,
  useRouteError,
  type RouteObject,
} from 'react-router';
import { isClassAdmin } from '@diary/shared';
import { RouterProvider } from 'react-router/dom';
import { ApiError } from './api/client.js';
import { useFeatures, useMe, useSession, type Me, type Session } from './api/session.js';
import { UploadQueue } from './components/UploadQueue.js';
import { OfflineBanner, UpdateBanner, reloadToNewest } from './components/AppBanners.js';
import { AppShell } from './components/AppShell.js';
import { AuthLayout } from './components/AuthLayout.js';
import { Button } from './components/Button.js';
import { shortRef } from './components/Notice.js';
import { EmptyState, ErrorState, LoadingState } from './components/States.js';
import { useT } from './i18n/index.js';
import { applyAppearance } from './lib/appearance.js';
import { inviteToReturnTo, joinPath } from './lib/joining.js';
import { landingPath } from './lib/landing.js';
import { AboutScreen } from './screens/about/AboutScreen.js';
import { AccountScreen } from './screens/account/AccountScreen.js';
import { DetailsGate } from './screens/account/DetailsGate.js';
import { EnrolScreen } from './screens/auth/EnrolScreen.js';
import { ForgotPasswordScreen } from './screens/auth/ForgotPasswordScreen.js';
import { LoginScreen } from './screens/auth/LoginScreen.js';
import { JoinScreen } from './screens/join/JoinScreen.js';

/** Waits for the session; a failed check (not "signed out", which is a valid answer) offers a retry. */
function SessionGate({ children }: { children: (session: Session) => ReactNode }) {
  const query = useSession();
  if (query.isPending) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  return <>{children(query.data)}</>;
}

function PublicLayout() {
  // Someone who came from an invite link to sign in goes back to it.
  const invite = inviteToReturnTo(useLocation().state);
  return (
    <SessionGate>
      {(session) =>
        session.status === 'ready' || session.status === 'enrol' ? (
          <Navigate to={invite === null ? '/' : joinPath(invite)} replace />
        ) : (
          <Outlet />
        )
      }
    </SessionGate>
  );
}

function PrivateLayout() {
  return (
    <SessionGate>
      {(session) => {
        if (session.status === 'anonymous' || session.status === 'totp') {
          return <Navigate to="/login" replace />;
        }
        if (session.status === 'enrol') return <EnrolScreen />;
        return (
          <>
            <ApplyAppearance
              fontSize={session.me.fontSize}
              theme={session.me.theme}
              palette={session.me.palette}
            />
            <DetailsGate key={session.me.id} session={session}>
              <AppShell isSysAdmin={session.me.isSysAdmin} recitation={session.features.recitation}>
                <UploadQueue />
                <Outlet />
              </AppShell>
            </DetailsGate>
          </>
        );
      }}
    </SessionGate>
  );
}

/** Keeps the page in step with the signed-in user's saved text size, theme and palette. */
function ApplyAppearance({ fontSize, theme, palette }: Parameters<typeof applyAppearance>[0]) {
  useEffect(() => applyAppearance({ fontSize, theme, palette }), [fontSize, theme, palette]);
  return null;
}

/** Screens for some people only; the server refuses the others anyway, this just shows "not found". */
function Only({ who }: { who: (me: Me) => boolean }) {
  const me = useMe();
  return who(me) ? <Outlet /> : <NotFound />;
}

/** The recitation screens exist only while the server has the page switched on (RECITATION_ENABLED). */
function WithRecitation() {
  return useFeatures().recitation ? <Outlet /> : <NotFound />;
}

/** Detail screens hide the phone tab bar and show a back button instead (FRONTEND.md §3). */
const detail = { handle: { detail: true } };
/** Screens with several panes use the full width on large screens. */
const wide = { handle: { wide: true } };

// Every diary screen shows or edits entries with Tiptap, so they load on first use and sign-in stays light.
const diaryRoutes: RouteObject[] = [
  {
    path: '/diary',
    lazy: async () => ({
      Component: (await import('./screens/diary/MyDiaryScreen.js')).MyDiaryScreen,
    }),
  },
  {
    path: '/class',
    ...wide,
    lazy: async () => ({
      Component: (await import('./screens/class/ClassScreen.js')).ClassScreen,
    }),
  },
  {
    path: '/class/archive',
    ...wide,
    lazy: async () => ({
      Component: (await import('./screens/class/ArchiveScreen.js')).ArchiveScreen,
    }),
  },
  {
    path: '/class/homework/:id',
    ...detail,
    lazy: async () => ({
      Component: (await import('./screens/class/HomeworkScreen.js')).HomeworkScreen,
    }),
  },
  // 開放日記 became part of 課堂 (D32): old links and bookmarks still land on the shared entries.
  { path: '/open', element: <OpenRedirect /> },
  // 批閱 became part of Class (D42): old links land there, an unread link on Unread.
  { path: '/review', element: <ReviewRedirect /> },
  {
    path: '/diary/:id/edit',
    ...detail,
    lazy: async () => ({
      Component: (await import('./screens/diary/EditorScreen.js')).EditorScreen,
    }),
  },
  // The same editor inside Class (writing for the class, homework responses), so Back and the tab stay there.
  {
    path: '/class/write/:id',
    ...detail,
    lazy: async () => ({
      Component: (await import('./screens/diary/EditorScreen.js')).EditorScreen,
    }),
  },
];

// Class admins' screens: a class's members, and the announcement editor (Tiptap). Both load on first use too.
const classAdminRoutes: RouteObject[] = [
  {
    path: '/class/:id/members',
    ...detail,
    lazy: async () => ({
      Component: (await import('./screens/class/MembersScreen.js')).MembersScreen,
    }),
  },
  {
    path: '/class/announcements/:id/edit',
    ...detail,
    lazy: async () => ({
      Component: (await import('./screens/class/AnnouncementEditorScreen.js'))
        .AnnouncementEditorScreen,
    }),
  },
];

// SYS_ADMIN screens: accounts and metadata only, never diary content (spec §1).
const adminRoutes: RouteObject[] = [
  {
    lazy: async () => ({
      Component: (await import('./screens/admin/AdminLayout.js')).AdminLayout,
    }),
    children: adminScreens(),
  },
];

function adminScreens(): RouteObject[] {
  return [
    { path: '/admin', element: <Navigate to="/admin/attention" replace /> },
    {
      path: '/admin/attention',
      lazy: async () => ({
        Component: (await import('./screens/admin/AttentionScreen.js')).AttentionScreen,
      }),
    },
    {
      path: '/admin/activity',
      ...wide,
      lazy: async () => ({
        Component: (await import('./screens/admin/ActivityScreen.js')).ActivityScreen,
      }),
    },
    {
      path: '/admin/users',
      ...wide,
      lazy: async () => ({
        Component: (await import('./screens/admin/UsersScreen.js')).UsersScreen,
      }),
    },
    // Classes sit under Users (D53): the menu has no room for another tab.
    {
      path: '/admin/users/classes',
      ...detail,
      lazy: async () => ({
        Component: (await import('./screens/admin/ClassesScreen.js')).ClassesScreen,
      }),
    },
    {
      path: '/admin/users/classes/:id',
      ...detail,
      lazy: async () => ({
        Component: (await import('./screens/admin/ClassEditScreen.js')).ClassEditScreen,
      }),
    },
    {
      path: '/admin/users/:id',
      ...detail,
      lazy: async () => ({
        Component: (await import('./screens/admin/UserFormScreen.js')).UserFormScreen,
      }),
    },
    {
      element: <WithRecitation />,
      children: [
        {
          path: '/admin/count',
          // Reached from 報數: a back button on phones, and room for the tables.
          handle: { detail: true, wide: true },
          lazy: async () => ({
            Component: (await import('./screens/admin/CountAdminScreen.js')).CountAdminScreen,
          }),
        },
      ],
    },
    {
      path: '/admin/documents',
      ...wide,
      lazy: async () => ({
        Component: (await import('./screens/admin/DocumentsScreen.js')).DocumentsScreen,
      }),
    },
  ];
}

function OpenRedirect() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  params.set('type', 'diaries');
  return <Navigate to={`/class?${params.toString()}`} replace />;
}

function ReviewRedirect() {
  const { search } = useLocation();
  const unread = new URLSearchParams(search).get('unread') === 'true';
  return <Navigate to={unread ? '/class?unread=true' : '/class'} replace />;
}

function Home() {
  const { data } = useSession();
  if (data?.status !== 'ready') return null;
  return <Navigate to={landingPath(data.me.highestRole)} replace />;
}

function NotFound() {
  const t = useT();
  return (
    <EmptyState title={t('state.notFound')}>
      <Link to="/">{t('state.backHome')}</Link>
    </EmptyState>
  );
}

/** Last resort for a crash while rendering: a way out, and the error ref when the API was involved. */
function Crashed() {
  const t = useT();
  const error = useRouteError();
  const requestId = error instanceof ApiError ? error.requestId : null;
  return (
    <AuthLayout>
      <div role="alert">
        <h1>{t('state.crashed')}</h1>
        <p>{t('state.crashedDetail')}</p>
        {requestId && <p>{t('common.errorRef', { id: shortRef(requestId) })}</p>}
      </div>
      {/* A crash right after a release is often the old version missing its files: reload onto the new one. */}
      <Button variant="primary" wide onClick={() => void reloadToNewest('/')}>
        {t('state.reload')}
      </Button>
    </AuthLayout>
  );
}

const countRoute: RouteObject = {
  path: '/count',
  lazy: async () => ({
    Component: (await import('./screens/count/CountScreen.js')).CountScreen,
  }),
};

const router = createBrowserRouter([
  {
    element: (
      <>
        <ScrollRestoration />
        <OfflineBanner />
        <UpdateBanner />
        <Outlet />
      </>
    ),
    errorElement: <Crashed />,
    children: [
      // An invite link (D55), for people with and without a session.
      { path: '/join', element: <JoinScreen /> },
      {
        element: <PublicLayout />,
        children: [
          { path: '/login', element: <LoginScreen /> },
          { path: '/forgot-password', element: <ForgotPasswordScreen /> },
        ],
      },
      {
        element: <PrivateLayout />,
        children: [
          { index: true, element: <Home /> },
          { path: '/me', element: <AccountScreen /> },
          { path: '/about', element: <AboutScreen /> },
          ...diaryRoutes,
          {
            element: <Only who={(me) => isClassAdmin(me.highestRole)} />,
            children: classAdminRoutes,
          },
          { element: <Only who={(me) => me.isSysAdmin} />, children: adminRoutes },
          { element: <WithRecitation />, children: [countRoute] },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
