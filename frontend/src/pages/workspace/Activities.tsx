import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';

export default function Activities() {
  return <ResourcePage config={RESOURCES.activities} />;
}
