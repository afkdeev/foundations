export interface HmpCharacterUiPlayer {
    id: number;
    emit(eventName: string, payloadJson?: string): void;
}

export interface HmpCharacterAppearancePlayer extends HmpCharacterUiPlayer {
    getTransmog?(): string;
    setTransmog?(transmog: string): void;
    setCosmetic?(slot: string, cosmetic: HogwartsMpCosmeticOptions | null): void;
}

export interface HmpCharacterUiOpenOptions {
    mode?: "join" | "create" | "wardrobe" | string;
}

export interface HmpCharacterCard {
    id: number;
    slot: number;
    name: string;
}

export interface HmpCharacterLook {
    characterId: number;
    look: HogwartsMpLook | null;
    transmog: string;
}

export interface HmpCharacterUiModel {
    mode: string;
    title: string;
    subtitle: string;
    characters: HmpCharacterCard[];
    activeCharacterId: number | null;
    lastCharacterId: number | null;
    limit: number;
    full: boolean;
    allowDelete: boolean;
    canClose: boolean;
}

export interface HmpCharactersUi<P extends HmpCharacterUiPlayer = HmpCharacterUiPlayer> {
    open(player: P, options?: HmpCharacterUiOpenOptions): Promise<HmpCharacterUiModel>;
    close(player: P): boolean;
}

export interface HmpCharactersAppearance<P extends HmpCharacterAppearancePlayer = HmpCharacterAppearancePlayer> {
    getTransmog(player: P): Promise<string>;
    listTransmogs(): string[];
    setTransmog(player: P, transmog: string): Promise<boolean>;
    clearTransmog(player: P): Promise<boolean>;
    /** The active character's saved cosmetic slots, in the order they were filled. */
    getCosmetics(player: P): Promise<Record<string, HogwartsMpCosmeticOptions>>;
    /**
     * Wears a gear look or 1-4 meshes in a cosmetic slot and saves it with the active character; null
     * empties the slot. Resolves false on a host without cosmetics (before ArcaneMP 1.16) or with
     * `cosmetics` off; rejects input the host would refuse and a slot outside `cosmeticSlots`.
     */
    setCosmetic(player: P, slot: string, cosmetic: HogwartsMpCosmeticOptions | null): Promise<boolean>;
    /** Empties every saved cosmetic slot of the active character; false when there was none or cosmetics are unavailable. */
    clearCosmetics(player: P): Promise<boolean>;
}

export interface HmpCharacters<P extends HmpCharacterAppearancePlayer = HmpCharacterAppearancePlayer> {
    ui: HmpCharactersUi<P>;
    appearance: HmpCharactersAppearance<P>;
}
