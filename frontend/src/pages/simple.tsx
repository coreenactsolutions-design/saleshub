import { RESOURCES } from '../lib/resources';
import { ResourcePage } from '../components/ResourcePage';

export const Contacts = () => <ResourcePage config={RESOURCES.contacts} />;
export const Activities = () => <ResourcePage config={RESOURCES.activities} />;
export const SalesOrders = () => <ResourcePage config={RESOURCES['sales-orders']} />;
export const Contracts = () => <ResourcePage config={RESOURCES.contracts} />;
export const Payments = () => <ResourcePage config={RESOURCES.payments} />;
export const Campaigns = () => <ResourcePage config={RESOURCES.campaigns} />;
export const Partners = () => (
  <ResourcePage
    config={RESOURCES.partners}
    toolbarExtra={<a className="btn btn-sm" href="/deal-registrations">Deal registrations</a>}
  />
);
export const DealRegistrations = () => <ResourcePage config={RESOURCES['deal-registrations']} />;
export const Workflows = () => <ResourcePage config={RESOURCES.workflows} />;
