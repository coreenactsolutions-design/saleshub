import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';

export default function SalesOrders() {
  return <ResourcePage config={RESOURCES['sales-orders']} />;
}
