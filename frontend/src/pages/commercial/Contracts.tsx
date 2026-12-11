import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';

export default function Contracts() {
  return <ResourcePage config={RESOURCES.contracts} />;
}
