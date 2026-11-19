import { createBrowserRouter, Navigate } from 'react-router-dom'
import { AppLayout, AuthGate } from '@/app/layout'
import { LoginPage, OnboardingPage, RegisterPage } from '@/features/auth/pages'
import { OverviewPage } from '@/features/overview/OverviewPage'
import { MeetingsPage } from '@/features/meetings/MeetingsPage'
import { NewMeetingPage } from '@/features/meetings/NewMeetingPage'
import { MeetingDetailPage } from '@/features/meetings/MeetingDetailPage'
import { TasksPage } from '@/features/tasks/TasksPage'
import { KnowledgePage } from '@/features/knowledge/KnowledgePage'
import { TeamPage } from '@/features/team/TeamPage'
import { ProjectsPage } from '@/features/team/ProjectsPage'
import { SettingsPage } from '@/features/team/SettingsPage'
import { ConnectBotPage } from '@/features/team/ConnectBotPage'

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/register', element: <RegisterPage /> },
  {
    element: <AuthGate />,
    children: [
      { path: '/onboarding', element: <OnboardingPage /> },
      {
        element: <AppLayout />,
        children: [
          { path: '/', element: <OverviewPage /> },
          { path: '/meetings', element: <MeetingsPage /> },
          { path: '/meetings/new', element: <NewMeetingPage /> },
          { path: '/meetings/:id', element: <MeetingDetailPage /> },
          { path: '/tasks', element: <TasksPage /> },
          { path: '/knowledge', element: <KnowledgePage /> },
          { path: '/projects', element: <ProjectsPage /> },
          { path: '/team', element: <TeamPage /> },
          { path: '/settings', element: <SettingsPage /> },
          { path: '/connect-bot', element: <ConnectBotPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])
