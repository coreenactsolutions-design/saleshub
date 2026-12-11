import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';

export default function Payments() {
  return <ResourcePage config={RESOURCES.payments} />;
}
