import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { AdminPage } from './admin/AdminPage'
import { DemoPanel } from './demo/DemoPanel'
import { Devices } from './resident/Devices'
import { Interests } from './resident/Interests'
import { NoticeChat } from './resident/NoticeChat'
import { NoticeDetail } from './resident/NoticeDetail'
import { ProposalResult } from './resident/ProposalResult'
import { ResidentHome } from './resident/ResidentHome'
import './index.css'

const router = createBrowserRouter([
  { path: '/', element: <ResidentHome /> },
  { path: '/notices/:noticeId', element: <NoticeDetail /> },
  { path: '/notices/:noticeId/chat', element: <NoticeChat /> },
  { path: '/proposals/:proposalId', element: <ProposalResult /> },
  { path: '/interests', element: <Interests /> },
  { path: '/devices', element: <Devices /> },
  { path: '/admin', element: <AdminPage /> },
  { path: '/demo', element: <DemoPanel /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
