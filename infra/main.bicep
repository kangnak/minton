targetScope = 'resourceGroup'

@description('Short name used as the prefix for every resource.')
@minLength(3)
@maxLength(14)
param appName string = 'minton'

@description('Region for the Static Web App. Must be one of the SWA-supported regions.')
@allowed([
  'eastasia'
  'eastus2'
  'westeurope'
  'westus2'
  'centralus'
])
param staticSiteLocation string = 'eastasia'

@description('Region for Cosmos DB. Defaults to the resource group location.')
param cosmosLocation string = resourceGroup().location

@description('''
Static Web Apps plan. Free covers Microsoft and GitHub sign-in, which are
pre-configured providers. Google is a custom OpenID Connect provider and needs
Standard — `npm run google:enable` sets both this and enableGoogleLogin.
''')
@allowed([ 'Free', 'Standard' ])
param staticSiteSku string = 'Free'

@description('Add Google as a sign-in option. Requires the Standard plan.')
param enableGoogleLogin bool = false

@description('OAuth client ID from the Google console. Only used when enableGoogleLogin is true.')
param googleClientId string = ''

@description('OAuth client secret from the Google console. Only used when enableGoogleLogin is true.')
@secure()
param googleClientSecret string = ''

@description('''
Accounts that are always administrators, comma separated. These bootstrap the
allowlist so the first organizer can sign in to a fresh deployment and invite
everyone else from the app.

An entry may be provider-qualified (`github:octocat`, `aad:you@club.com`) or a
bare email, which matches that address on any provider.
''')
param allowedUsers string

@description('Allow anyone with the link to read club data without signing in.')
param publicRead bool = false

@description('Claim the one free-tier Cosmos account per subscription. Fails if already used.')
param useCosmosFreeTier bool = false

// Google sign-in cannot run on the Free plan, so enabling it forces Standard
// rather than failing at runtime with a confusing auth error.
var effectiveSku = enableGoogleLogin ? 'Standard' : staticSiteSku
var authProviders = enableGoogleLogin ? 'aad,github,google' : 'aad,github'

var suffix = uniqueString(resourceGroup().id)
var cosmosAccountName = toLower('${appName}-cosmos-${suffix}')
var staticSiteName = '${appName}-web-${suffix}'
var databaseName = 'minton'

resource cosmos 'Microsoft.DocumentDB/databaseAccounts@2024-05-15' = {
  name: cosmosAccountName
  location: cosmosLocation
  kind: 'GlobalDocumentDB'
  properties: {
    databaseAccountOfferType: 'Standard'
    enableFreeTier: useCosmosFreeTier
    // Serverless keeps a club-sized workload close to zero cost between sessions.
    capabilities: [
      { name: 'EnableServerless' }
    ]
    consistencyPolicy: {
      defaultConsistencyLevel: 'Session'
    }
    locations: [
      {
        locationName: cosmosLocation
        failoverPriority: 0
        isZoneRedundant: false
      }
    ]
    minimalTlsVersion: 'Tls12'
    disableLocalAuth: false
  }
}

resource database 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases@2024-05-15' = {
  parent: cosmos
  name: databaseName
  properties: {
    resource: {
      id: databaseName
    }
  }
}

var containers = [
  { name: 'players', partitionKey: '/id' }
  { name: 'conferences', partitionKey: '/id' }
  { name: 'matches', partitionKey: '/conferenceId' }
]

resource containerResources 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2024-05-15' = [
  for container in containers: {
    parent: database
    name: container.name
    properties: {
      resource: {
        id: container.name
        partitionKey: {
          paths: [ container.partitionKey ]
          kind: 'Hash'
        }
        indexingPolicy: {
          indexingMode: 'consistent'
          automatic: true
          includedPaths: [ { path: '/*' } ]
          excludedPaths: [ { path: '/"_etag"/?' } ]
        }
      }
    }
  }
]

resource staticSite 'Microsoft.Web/staticSites@2023-12-01' = {
  name: staticSiteName
  location: staticSiteLocation
  sku: {
    name: effectiveSku
    tier: effectiveSku
  }
  properties: {
    // The GitHub Actions workflow deploys with a deployment token, so the site
    // is created without a linked repository.
    allowConfigFileUpdates: true
    stagingEnvironmentPolicy: 'Enabled'
  }
}

resource staticSiteSettings 'Microsoft.Web/staticSites/config@2023-12-01' = {
  parent: staticSite
  name: 'appsettings'
  properties: union({
    COSMOS_CONNECTION_STRING: cosmos.listConnectionStrings().connectionStrings[0].connectionString
    COSMOS_DATABASE: databaseName
    ALLOWED_USERS: allowedUsers
    AUTH_PROVIDERS: authProviders
    PUBLIC_READ: string(publicRead)
  }, enableGoogleLogin ? {
    GOOGLE_CLIENT_ID: googleClientId
    GOOGLE_CLIENT_SECRET: googleClientSecret
  } : {})
  dependsOn: [ containerResources ]
}

@description('Paste this into the Google console as an Authorized redirect URI. Empty unless Google is enabled.')
output googleRedirectUri string = enableGoogleLogin ? 'https://${staticSite.properties.defaultHostname}/.auth/login/google/callback' : ''

@description('Sign-in options this deployment offers.')
output signInProviders string = authProviders

output staticSiteSku string = effectiveSku

output staticSiteName string = staticSite.name
output staticSiteHostname string = staticSite.properties.defaultHostname
output cosmosAccountName string = cosmos.name
output resourceGroupName string = resourceGroup().name
