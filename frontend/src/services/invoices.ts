import { getCopy } from '@/i18n';
import { isServerError } from '@/services/errors';
import { tabToken } from '@/services/tabSignIn';

// Same rule as api.ts: relative URLs (and the proxy) when VITE_API_BASE_URL is unset.
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export interface Invoice {
  id: string;
  invoice_number: string;
  date: string;
  package: string;
  package_tier: string;
  amount: number;
  currency: string;
  status: string;
}

export interface InvoicesResponse {
  invoices: Invoice[];
}

/**
 * Get all invoices for the current user
 */
export async function getUserInvoices(): Promise<InvoicesResponse> {
  const token = tabToken();
  
  if (!token) {
    throw new Error('No authentication token found');
  }

  const response = await fetch(`${API_BASE_URL}/api/user/invoices`, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(
      isServerError(response.status) ? getCopy().common.genericError : 'Failed to fetch invoices'
    );
  }

  return response.json();
}
