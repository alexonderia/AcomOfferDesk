import type { ReactNode } from 'react';
import AnalyticsOutlined from '@mui/icons-material/AnalyticsOutlined';
import DescriptionOutlined from '@mui/icons-material/DescriptionOutlined';
import FeedbackOutlined from '@mui/icons-material/FeedbackOutlined';
import FilePresentOutlinedIcon from '@mui/icons-material/FilePresentOutlined';
import GroupOutlined from '@mui/icons-material/GroupOutlined';
import HandshakeOutlined from '@mui/icons-material/HandshakeOutlined';
import HelpOutline from '@mui/icons-material/HelpOutlined';
import InsertDriveFileOutlined from '@mui/icons-material/InsertDriveFileOutlined';
import InsertInvitationOutlined from '@mui/icons-material/InsertInvitationOutlined';
import LanOutlinedIcon from '@mui/icons-material/LanOutlined';
import LogoutOutlined from '@mui/icons-material/LogoutOutlined';
import MonetizationOnOutlined from '@mui/icons-material/MonetizationOnOutlined';
import MoreHorizOutlined from '@mui/icons-material/MoreHorizOutlined';
import ModeEditOutline from '@mui/icons-material/ModeEditOutlined';
import PersonOutline from '@mui/icons-material/PersonOutlined';
import SpaceDashboardOutlined from '@mui/icons-material/SpaceDashboardOutlined';
import MonitorHeartOutlined from '@mui/icons-material/MonitorHeartOutlined';

const iconByKey: Record<string, ReactNode> = {
  system: <MonitorHeartOutlined fontSize="small" />,
  users: <PersonOutline fontSize="small" />,
  hierarchy: <LanOutlinedIcon fontSize="small" />,
  requests: <InsertDriveFileOutlined fontSize="small" />,
  feedback: <FeedbackOutlined fontSize="small" />,
  'feedback-inbox': <FeedbackOutlined fontSize="small" />,
  offers: <FilePresentOutlinedIcon fontSize="small" />,
  roles: <GroupOutlined fontSize="small" />,
  contact: <ModeEditOutline fontSize="small" />,
  logout: <LogoutOutlined fontSize="small" />,
  dashboard: <SpaceDashboardOutlined fontSize="small" />,
  savings: <MonetizationOnOutlined fontSize="small" />,
  plan: <InsertInvitationOutlined fontSize="small" />,
  employees: <GroupOutlined fontSize="small" />,
  economists: <GroupOutlined fontSize="small" />,
  contractors: <HandshakeOutlined fontSize="small" />,
  admins: <PersonOutline fontSize="small" />,
  my: <FilePresentOutlinedIcon fontSize="small" />,
  open: <InsertDriveFileOutlined fontSize="small" />,
  more: <MoreHorizOutlined fontSize="small" />,
  profile: <PersonOutline fontSize="small" />,
  guide: <HelpOutline fontSize="small" />,
  normative: <DescriptionOutlined fontSize="small" />,
  'dashboard-process': <AnalyticsOutlined fontSize="small" />,
  'dashboard-savings': <MonetizationOnOutlined fontSize="small" />,
  'dashboard-plan': <InsertInvitationOutlined fontSize="small" />,
};

export const getHeaderNavigationIcon = (key: string) => iconByKey[key] ?? <InsertDriveFileOutlined fontSize="small" />;
