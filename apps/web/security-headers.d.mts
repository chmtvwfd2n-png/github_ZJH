export declare function buildWebContentSecurityPolicy(options?: { production?: boolean }): string;

export interface WebSecurityHeader {
  key: string;
  value: string;
}

export declare function buildWebSecurityHeaders(options?: { production?: boolean }): WebSecurityHeader[];

export declare const WEB_PERMISSIONS_POLICY: string;
export declare const WEB_HSTS_VALUE: string;
