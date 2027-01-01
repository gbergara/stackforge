//! What a country's law says about owning a home, in words: the amounts are in `property.rs`.
use serde::Serialize;

use crate::feed::msg;
use crate::state::FeedMessage;

/// What an owner's monthly costs are called there.
pub fn costs_label(cc: &str) -> FeedMessage {
    let key = match cc {
        "ES" => "Community, IBI, upkeep",
        "PL" => "Housing association fees, property tax, upkeep",
        "FR" => "Co-ownership charges, taxe foncière, upkeep",
        "DE" => "Service charges (Hausgeld), Grundsteuer, upkeep",
        "IT" => "Condominium fees, ICI/IMU, upkeep",
        "PT" => "Condominium fees, IMI, upkeep",
        "GB" => "Service charge, upkeep (the tenant pays council tax)",
        "NL" => "Owners' association (VvE), OZB, upkeep",
        "IE" => "Management fees, Local Property Tax, upkeep",
        "RO" => "Association fees, building tax, upkeep",
        "US" => "HOA fees, property tax, upkeep",
        _ => "Community fees, property tax, upkeep",
    };
    msg(key, &[])
}

/// The rules of a country in a year: property tax, tax on rent, the shortest lease, and repaying a mortgage early.
#[derive(Serialize)]
pub struct HomeLaw {
    tax: FeedMessage,
    rent: FeedMessage,
    lease: FeedMessage,
    prepay: FeedMessage,
    /// false: an approximation for a country without its own rules
    own: bool,
}
pub fn home_law(cc: &str, y: f64) -> HomeLaw {
    let mut own = true;
    let [tax, rent, lease, prepay] = match cc {
        "ES" => [
            "IBI, the municipal property tax: about 0.4% of the value a year",
            match y {
                2_007.0.. => {
                    "Taxed as income after costs and interest, with a 60% reduction for a home let to live in (Ley 35/2006)"
                }
                2_003.0.. => {
                    "Taxed as income after costs and interest, with a 50% reduction for a home let to live in (Ley 46/2002)"
                }
                _ => "Taxed as income after costs and interest",
            },
            if (2_013.0..2_019.0).contains(&y) {
                "3 years (Ley 4/2013)"
            } else {
                "5 years (Ley de Arrendamientos Urbanos)"
            },
            "At most 0.25% on a variable-rate mortgage (Ley 41/2007; Ley 5/2019)",
        ],
        "PL" => [
            "Podatek od nieruchomości: a few złoty per m² of floor area a year, set by the municipality up to a national maximum",
            match y {
                2_023.0.. => {
                    "A flat 8.5% of the rent received, 12.5% above PLN 100,000 a year (Polski Ład)"
                }
                1_999.0.. => "A flat 8.5% of the rent received (Act of 20 November 1998)",
                _ => "Taxed as income at the income-tax scale",
            },
            "No minimum: leases are agreed freely, usually for a year (Civil Code)",
            "Up to 3% in the first three years, nothing after (Mortgage Credit Act 2017)",
        ],
        "FR" => [
            "Taxe foncière: about one month's rent a year (≈ 0.4% of the value)",
            "Micro-foncier: 30% allowance, then income tax and social charges",
            "3 years unfurnished (Loi du 6 juillet 1989)",
            "At most 3% of what you repay, and no more than six months' interest (Code de la consommation)",
        ],
        "DE" => [
            "Grundsteuer: about 0.2% of the value a year",
            "Taxed as income after costs, interest and depreciation (§21 EStG)",
            "Open-ended: the landlord needs a legal reason to end it (BGB §573)",
            "Compensation for the lost interest on a fixed rate (taken as 2%); nothing after 10 years (BGB §489)",
        ],
        "IT" => [
            if y >= 2_012.0 {
                "IMU on the cadastral value: about 0.3% of the market value"
            } else {
                "ICI on the cadastral value: about 0.3% of the market value"
            },
            if y >= 2_011.0 {
                "Cedolare secca: a flat 21% of the rent"
            } else {
                "IRPEF on 85% of the rent"
            },
            if y >= 1_999.0 {
                "4 + 4 years (Legge 431/1998)"
            } else {
                "4 years"
            },
            if y >= 2_007.0 {
                "None on a home mortgage (Decreto Bersani, 2007)"
            } else {
                "About 1%"
            },
        ],
        "PT" => [
            if y >= 2_004.0 {
                "IMI: 0.3–0.45% of the taxable value a year"
            } else {
                "Contribuição Autárquica: about 0.8% a year"
            },
            if y >= 2_013.0 {
                "A flat 28% of the rent after costs"
            } else {
                "Taxed as income at the IRS scale"
            },
            if y >= 2_019.0 {
                "At least 1 year (Lei 13/2019)"
            } else {
                "Agreed freely, usually a year"
            },
            if y >= 2_007.0 {
                "At most 0.5% on a variable rate, 2% fixed (DL 51/2007)"
            } else {
                "About 1%"
            },
        ],
        "GB" => [
            "Council tax: paid by whoever lives there, so your tenant pays it",
            "Taxed as income after costs",
            "Assured shorthold tenancy: 6 months at least (Housing Act 1988)",
            "The lender's charge during a fixed or discount period (taken as 2% in the first 5 years)",
        ],
        "NL" => [
            "OZB, the municipal property tax: about 0.1% of the WOZ value",
            if y >= 2_001.0 {
                "Box 3: a deemed return on the home's value, not the rent"
            } else {
                "Taxed as income"
            },
            "Open-ended, with strong tenant protection (Burgerlijk Wetboek 7:271)",
            "10–20% a year free; more pays the lender's interest difference (taken as 1%)",
        ],
        "IE" => [
            if y >= 2_013.0 {
                "Local Property Tax: 0.18% of the value a year"
            } else {
                "No tax on homes this year"
            },
            "Taxed as income after costs",
            match y {
                2_016.0.. => "6 years (Residential Tenancies Act)",
                2_004.0.. => "4 years (Residential Tenancies Act 2004)",
                _ => "Agreed freely",
            },
            "None on a variable rate",
        ],
        "RO" => [
            "Building tax: about 0.1% of the taxable value a year",
            match y {
                2_023.0.. => "10% of the rent after a 20% allowance",
                2_018.0.. => "10% of the rent after a 40% allowance",
                _ => "16% of the rent after a 40% allowance",
            },
            "No minimum",
            if y >= 2_010.0 {
                "None on a variable rate (OUG 50/2010)"
            } else {
                "About 1%"
            },
        ],
        "US" => [
            "Property tax: about 1.1% of the value a year on average",
            "Taxed as income after costs and depreciation (Schedule E)",
            "1 year by custom",
            "Usually none (Dodd–Frank Act, 2014)",
        ],
        _ => {
            own = false;
            [
                "A local property tax, approximated at 0.3% of the value a year",
                "Taxed as income at the country's income-tax rates (approximate)",
                "Taken as 1 year (approximate)",
                "Taken as 0.5% (approximate)",
            ]
        }
    }
    .map(|key| msg(key, &[]));
    HomeLaw {
        tax,
        rent,
        lease,
        prepay,
        own,
    }
}
