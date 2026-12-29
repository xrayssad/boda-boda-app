import { CarIcon, MotorcycleIcon, PackageIcon, TaxiIcon, VanIcon } from './icons';

// Phosphor has no bajaji, so it borrows the taxi; the name always stands beside it.
const ICONS = { boda: MotorcycleIcon, bajaji: TaxiIcon, car: CarIcon, xl: VanIcon, parcel: PackageIcon };

export default function Vehicle({ type, className = 'h-8 w-8', weight }) {
  const Icon = ICONS[type] || ICONS.boda;
  return <Icon className={className} weight={weight} aria-hidden="true" />;
}
