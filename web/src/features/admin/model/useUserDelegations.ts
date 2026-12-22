import { useEffect, useRef, useState } from "react";
import type { UserListItem } from "@entities/user";
import { ROLE } from "@shared/constants/roles";
import { useSystemToasts } from "@shared/ui/toasts";
import { getDepartmentDelegations, updateDepartmentDelegations, type UserDepartmentDelegations } from "@shared/api/users/getDepartmentDelegations";
import { getContractorDelegations, updateContractorDelegations, type UserContractorDelegations } from "@shared/api/users/getContractorDelegations";
import { getIndividuallyGrantedAccessCodes, withIndividualGrant } from "../model/delegationAccess";
export const useUserDelegations = (selectedUser: UserListItem | null, isContractorsTab: boolean | undefined, viewerRoleId: number | undefined) => {
    const { showSystemToast, showErrorToast } = useSystemToasts();
    const [departmentDelegations, setDepartmentDelegations] = useState<UserDepartmentDelegations | null>(null);
    const [departmentDelegationsError, setDepartmentDelegationsError] = useState<string | null>(null);
    const [isLoadingDepartmentDelegations, setIsLoadingDepartmentDelegations] = useState(false);
    const [isSavingDepartmentDelegations, setIsSavingDepartmentDelegations] = useState(false);
    const [contractorDelegations, setContractorDelegations] = useState<UserContractorDelegations | null>(null);
    const [contractorDelegationsError, setContractorDelegationsError] = useState<string | null>(null);
    const [isLoadingContractorDelegations, setIsLoadingContractorDelegations] = useState(false);
    const [isSavingContractorDelegations, setIsSavingContractorDelegations] = useState(false);
    const lastDelegationToastRef = useRef<string | null>(null);
    const targetEpoch = useRef(0);
    useEffect(() => {
        targetEpoch.current += 1;
        setIsSavingDepartmentDelegations(false);
        setIsSavingContractorDelegations(false);
        return () => { targetEpoch.current += 1; };
    }, [selectedUser?.user_id]);

    const shouldLoadDepartmentDelegations = Boolean(selectedUser
        && !selectedUser.actions.manage_access
        && !isContractorsTab
        && (viewerRoleId === ROLE.SUPERADMIN
            || viewerRoleId === ROLE.ADMIN
            || viewerRoleId === ROLE.PROJECT_MANAGER));
    useEffect(() => {
        if (!shouldLoadDepartmentDelegations || !selectedUser) {
            setDepartmentDelegations(null);
            setDepartmentDelegationsError(null);
            setIsLoadingDepartmentDelegations(false);
            return;
        }
        let isCancelled = false;
        setIsLoadingDepartmentDelegations(true);
        setDepartmentDelegationsError(null);
        void getDepartmentDelegations(selectedUser.user_id)
            .then((result) => {
            if (!isCancelled) {
                setDepartmentDelegations(result);
            }
        })
            .catch((error) => {
            if (!isCancelled) {
                const message = error instanceof Error ? error.message : '';
                setDepartmentDelegations(null);
                if (message.includes('403') || message.toLowerCase().includes('forbidden')) {
                    setDepartmentDelegationsError(null);
                    return;
                }
                setDepartmentDelegationsError(error instanceof Error ? error.message : 'Не удалось загрузить доступы');
            }
        })
            .finally(() => {
            if (!isCancelled) {
                setIsLoadingDepartmentDelegations(false);
            }
        });
        return () => {
            isCancelled = true;
        };
    }, [selectedUser?.user_id, shouldLoadDepartmentDelegations]);
    const shouldLoadContractorDelegations = Boolean(selectedUser
        && !selectedUser.actions.manage_access
        && !isContractorsTab
        && selectedUser.role_id === ROLE.LEAD_ECONOMIST
        && (viewerRoleId === ROLE.SUPERADMIN
            || viewerRoleId === ROLE.ADMIN));
    useEffect(() => {
        if (!shouldLoadContractorDelegations || !selectedUser) {
            setContractorDelegations(null);
            setContractorDelegationsError(null);
            setIsLoadingContractorDelegations(false);
            return;
        }
        let isCancelled = false;
        setIsLoadingContractorDelegations(true);
        setContractorDelegationsError(null);
        void getContractorDelegations(selectedUser.user_id)
            .then((result) => {
            if (!isCancelled) {
                setContractorDelegations(result);
            }
        })
            .catch((error) => {
            if (!isCancelled) {
                setContractorDelegations(null);
                setContractorDelegationsError(error instanceof Error ? error.message : 'Не удалось загрузить доступы к контрагентам');
            }
        })
            .finally(() => {
            if (!isCancelled) {
                setIsLoadingContractorDelegations(false);
            }
        });
        return () => {
            isCancelled = true;
        };
    }, [selectedUser?.user_id, shouldLoadContractorDelegations]);
    useEffect(() => {
        const warningMessage = departmentDelegations?.warning ?? null;
        const errorMessage = departmentDelegationsError;
        const nextMessage = errorMessage || warningMessage;
        if (!nextMessage) {
            lastDelegationToastRef.current = null;
            return;
        }
        if (lastDelegationToastRef.current === nextMessage) {
            return;
        }
        if (errorMessage) {
            showErrorToast(errorMessage);
        }
        else if (warningMessage) {
            showSystemToast({
                severity: 'warning',
                message: warningMessage,
            });
        }
        lastDelegationToastRef.current = nextMessage;
    }, [departmentDelegations?.warning, departmentDelegationsError, showErrorToast, showSystemToast]);
    const handleDelegationToggle = (code: string, enabled: boolean) => {
        setDepartmentDelegations((prev) => {
            if (!prev) {
                return prev;
            }
            return {
                ...prev,
                accesses: prev.accesses.map((item) => item.code === code
                    ? withIndividualGrant(item, enabled)
                    : item),
            };
        });
    };
    const handleSaveDepartmentDelegations = async () => {
        const epoch = targetEpoch.current;
        const isCurrent = () => epoch === targetEpoch.current;
        if (!selectedUser || !departmentDelegations) {
            return;
        }
        if (!departmentDelegations.canManage) {
            return;
        }
        setIsSavingDepartmentDelegations(true);
        setDepartmentDelegationsError(null);
        try {
            const nextState = await updateDepartmentDelegations(selectedUser.user_id, getIndividuallyGrantedAccessCodes(departmentDelegations.accesses));
            if (!isCurrent()) return;
            setDepartmentDelegations(nextState);
            showSystemToast({
                severity: 'success',
                message: 'Дополнительные доступы обновлены.',
            });
        }
        catch (error) {
            if (!isCurrent()) return;
            const message = error instanceof Error ? error.message : 'Не удалось сохранить доступы';
            setDepartmentDelegationsError(message);
            if (selectedUser) {
                void getDepartmentDelegations(selectedUser.user_id)
                    .then((state) => { if (isCurrent()) setDepartmentDelegations(state); })
                    .catch(() => undefined);
            }
        }
        finally {
            if (isCurrent()) setIsSavingDepartmentDelegations(false);
        }
    };
    const handleContractorDelegationToggle = (code: string, enabled: boolean) => {
        setContractorDelegations((prev) => {
            if (!prev) {
                return prev;
            }
            return {
                ...prev,
                accesses: prev.accesses.map((item) => item.code === code
                    ? withIndividualGrant(item, enabled)
                    : item),
            };
        });
    };
    const handleSaveContractorDelegations = async () => {
        const epoch = targetEpoch.current;
        const isCurrent = () => epoch === targetEpoch.current;
        if (!selectedUser || !contractorDelegations || !contractorDelegations.canManage) {
            return;
        }
        setIsSavingContractorDelegations(true);
        setContractorDelegationsError(null);
        try {
            const nextState = await updateContractorDelegations(selectedUser.user_id, getIndividuallyGrantedAccessCodes(contractorDelegations.accesses));
            if (!isCurrent()) return;
            setContractorDelegations(nextState);
            showSystemToast({
                severity: 'success',
                message: 'Доступ к контрагентам обновлён.',
            });
        }
        catch (error) {
            if (!isCurrent()) return;
            const message = error instanceof Error ? error.message : 'Не удалось сохранить доступы';
            setContractorDelegationsError(message);
            void getContractorDelegations(selectedUser.user_id)
                .then((state) => { if (isCurrent()) setContractorDelegations(state); })
                .catch(() => undefined);
        }
        finally {
            if (isCurrent()) setIsSavingContractorDelegations(false);
        }
    };
    return { shouldLoadDepartmentDelegations, shouldLoadContractorDelegations, departmentDelegations, setDepartmentDelegations, departmentDelegationsError, setDepartmentDelegationsError, isLoadingDepartmentDelegations, setIsLoadingDepartmentDelegations, isSavingDepartmentDelegations, setIsSavingDepartmentDelegations, contractorDelegations, setContractorDelegations, contractorDelegationsError, setContractorDelegationsError, isLoadingContractorDelegations, setIsLoadingContractorDelegations, isSavingContractorDelegations, setIsSavingContractorDelegations, handleDelegationToggle, handleSaveDepartmentDelegations, handleContractorDelegationToggle, handleSaveContractorDelegations };
};
