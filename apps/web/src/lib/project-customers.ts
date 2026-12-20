import type { Customer, PaginatedResult } from './api';

// The customers endpoint is paginated; do not treat its first page as the full list.
export async function loadProjectCustomers(fetchPage: (page: number) => Promise<PaginatedResult<Customer>>): Promise<Customer[]> {
  const byId = new Map<string, Customer>();
  let page = 1;
  while (true) {
    const result = await fetchPage(page);
    const { pagination } = result;
    if (pagination.page !== page || !Number.isSafeInteger(pagination.totalPages) || pagination.totalPages < 0) {
      throw new Error('Invalid customer pagination response');
    }
    for (const customer of result.data) byId.set(customer.id, customer);
    if (page >= pagination.totalPages) break;
    page += 1;
  }
  return [...byId.values()].sort((a,b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));
}

export function filterProjectCustomers(customers: Customer[], search: string): Customer[] {
  const query = search.trim().toLocaleLowerCase();
  if (!query) return customers;
  const digits = query.replace(/\D/g, '');
  const phoneSearch = /^[\s+().\d-]+$/.test(query) && digits.length > 0;
  return customers.filter(customer =>
    customer.name.toLocaleLowerCase().includes(query) ||
    (phoneSearch && [customer.phone, customer.alternatePhone].some(phone => phone?.replace(/\D/g, '').includes(digits)))
  );
}
