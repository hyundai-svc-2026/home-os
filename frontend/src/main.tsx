import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { DemoPanel } from './demo/DemoPanel'
import { NoticeDetail } from './resident/NoticeDetail'
import { ResidentHome } from './resident/ResidentHome'
import './index.css'

const router = createBrowserRouter([
  { path: '/', element: <ResidentHome /> },
  { path: '/notices/:noticeId', element: <NoticeDetail /> },
  { path: '/demo', element: <DemoPanel /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
