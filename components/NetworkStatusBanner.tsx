import React from 'react';
import { Wifi, WifiOff, AlertTriangle } from 'lucide-react';
import { NetworkQuality, useNetworkStatus } from '../utils/offlineSync';

export interface NetworkStatusBannerProps {
  status?: NetworkQuality;
  justReconnected?: boolean;
  className?: string;
}

const BANNER_BASE_STYLE: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '5px 12px',
  color: '#ffffff',
  fontSize: '12px',
  lineHeight: 1.35,
  fontWeight: 600,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '6px',
  textAlign: 'center',
  zIndex: 30,
  flexShrink: 0,
};

export const NetworkStatusBanner: React.FC<NetworkStatusBannerProps> = ({
  status: statusProp,
  justReconnected: justReconnectedProp,
  className,
}) => {
  const detected = useNetworkStatus();
  const status = statusProp ?? detected.status;
  const justReconnected = justReconnectedProp ?? detected.justReconnected;

  if (status === 'offline') {
    return (
      <div
        role="status"
        aria-live="polite"
        className={className}
        style={{
          ...BANNER_BASE_STYLE,
          backgroundColor: '#dc2626',
          borderBottom: '1px solid #b91c1c',
        }}
      >
        <WifiOff size={14} aria-hidden="true" />
        <span>No Network Available</span>
      </div>
    );
  }

  if (justReconnected) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={className}
        style={{
          ...BANNER_BASE_STYLE,
          backgroundColor: '#16a34a',
          borderBottom: '1px solid #15803d',
        }}
      >
        <Wifi size={14} aria-hidden="true" />
        <span>Network Available</span>
      </div>
    );
  }

  if (status === 'slow') {
    return (
      <div
        role="status"
        aria-live="polite"
        className={className}
        style={{
          ...BANNER_BASE_STYLE,
          backgroundColor: '#ea580c',
          borderBottom: '1px solid #c2410c',
        }}
      >
        <AlertTriangle size={14} aria-hidden="true" />
        <span>Slow Network — Changes saved locally</span>
      </div>
    );
  }

  return null;
};

export default NetworkStatusBanner;
