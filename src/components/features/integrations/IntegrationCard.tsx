/**
 * Integration Card Component
 *
 * Displays an integration option with connection status
 */

import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Loader2, Settings, AlertTriangle } from 'lucide-react';

interface IntegrationCardProps {
  name: string;
  description: string;
  logoUrl: string;
  isConnected: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onConfigure?: () => void;
  isConnecting?: boolean;
  isDisconnecting?: boolean;
  comingSoon?: boolean;
  platformRequirement?: string;
  needsReconnection?: boolean;
}

export const IntegrationCard: React.FC<IntegrationCardProps> = ({
  name,
  description,
  logoUrl,
  isConnected,
  onConnect,
  onDisconnect,
  onConfigure,
  isConnecting = false,
  isDisconnecting = false,
  comingSoon = false,
  platformRequirement,
  needsReconnection = false,
}) => {
  const isLoading = isConnecting || isDisconnecting;

  return (
    <Card className="hover:shadow-lg transition-shadow duration-200 relative h-full">
      <CardContent className="h-full p-4">
        {/* Platform Requirement Badge - Top Right */}
        {platformRequirement && (
          <div className="absolute top-2 right-2">
            <Badge variant="secondary" className="text-xs px-1.5 py-0.5 bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/20 dark:text-blue-400 dark:border-blue-800">
              {platformRequirement}
            </Badge>
          </div>
        )}

        <div className="flex h-full flex-col space-y-3">
          {/* Integration Logo */}
          <div className="w-16 h-16 rounded-lg bg-white border border-gray-200 flex items-center justify-center flex-shrink-0 shadow-sm">
            <img
              src={logoUrl}
              alt={`${name} logo`}
              className="w-14 h-14 object-contain rounded"
              onError={(e) => {
                // Fallback to placeholder if image fails to load
                const target = e.target as HTMLImageElement;
                target.src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56"><rect width="56" height="56" fill="%23e5e7eb" rx="4"/><text x="28" y="28" font-size="16" text-anchor="middle" dy=".3em" fill="%236b7280" font-weight="bold">QB</text></svg>';
              }}
            />
          </div>

          {/* Title and Description */}
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
              {name}
            </h3>
            <p className="min-h-10 text-xs leading-5 text-gray-500 dark:text-gray-400 line-clamp-2">
              {description}
            </p>
          </div>

          {/* Connection Status or Action */}
          <div className="mt-auto pt-1">
            {comingSoon ? (
              <Badge variant="secondary" className="bg-gray-100 text-gray-600">
                Coming Soon
              </Badge>
            ) : (
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className={`inline-flex items-center px-2.5 py-1 rounded-md border text-xs font-medium ${
                    needsReconnection
                      ? 'bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-900/20 dark:border-amber-800 dark:text-amber-400'
                      : isConnected
                        ? 'bg-green-50 border-green-200 text-green-700 dark:bg-green-900/20 dark:border-green-800 dark:text-green-400'
                        : 'bg-gray-50 border-gray-300 text-gray-700 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-300'
                  }`}>
                    {isConnecting ? (
                      <>
                        <Loader2 className="w-3 h-3 mr-1.5 animate-spin" />
                        Connecting...
                      </>
                    ) : isDisconnecting ? (
                      <>
                        <Loader2 className="w-3 h-3 mr-1.5 animate-spin" />
                        Disconnecting...
                      </>
                    ) : needsReconnection ? (
                      <>
                        <AlertTriangle className="w-3 h-3 mr-1.5" />
                        Reconnect
                      </>
                    ) : isConnected ? (
                      'Connected'
                    ) : (
                      'Connect'
                    )}
                  </span>
                  {isConnected && onConfigure && (
                    <button
                      onClick={onConfigure}
                      disabled={isLoading}
                      className="p-1.5 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-colors"
                      title="Settings"
                    >
                      <Settings className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <button
                  onClick={isConnected && !needsReconnection ? onDisconnect : onConnect}
                  disabled={isLoading}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    isConnected && !needsReconnection
                      ? 'bg-coral hover:bg-coral-dark'
                      : needsReconnection
                        ? 'bg-coral hover:bg-coral-dark'
                        : 'bg-gray-300 hover:bg-gray-400'
                  }`}
                  role="switch"
                  aria-checked={isConnected && !needsReconnection}
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    isConnected && !needsReconnection ? 'translate-x-6' : 'translate-x-1'
                  }`} />
                </button>
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
