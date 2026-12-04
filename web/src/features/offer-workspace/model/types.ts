import type { OfferContractorInfo } from '@shared/api/offers/getOfferContractorInfo';
import type { OfferWorkspace } from '@shared/api/offers/getOfferWorkspace';

export type OfferWorkspaceState = {
  workspace: OfferWorkspace | null;
  contractorInfo: OfferContractorInfo | null;
  selectedOfferId: number;
  errorMessage: string | null;
  isLoading: boolean;
};
