import { RESOURCES } from '@/lib/resources';
import { ResourcePage } from '@/components/crud/ResourcePage';

export default function Campaigns() {
  return <ResourcePage config={RESOURCES.campaigns} />;
}
