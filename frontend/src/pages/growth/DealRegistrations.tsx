import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';

export default function DealRegistrations() {
  return <ResourcePage config={RESOURCES['deal-registrations']} />;
}
