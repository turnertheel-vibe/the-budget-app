/**
 * Navigation shell — React Navigation bottom tabs in prototype order:
 * Home · Activity · Plan · (+) · Savings · Year · Settings.
 * The center (+) is not a tab: it opens the Add Transaction sheet (modal).
 * Stack screens (Labels, Accounts, Reimbursement Log) sit above the tabs.
 */
import { Platform, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { BottomTabBarButtonProps } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme } from '../theme';
import { hairline, type } from '../design';
import { PressableScale } from '../components/ui';
import { MonthProvider } from '../components/MonthContext';
import { HomeScreen } from '../screens/HomeScreen';
import { ActivityScreen } from '../screens/ActivityScreen';
import { PlanScreen } from '../screens/PlanScreen';
import { SavingsScreen } from '../screens/SavingsScreen';
import { YearScreen } from '../screens/YearScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { LabelsScreen } from '../screens/LabelsScreen';
import { AccountsScreen } from '../screens/AccountsScreen';
import { ReimbursementLogScreen } from '../screens/ReimbursementLogScreen';
import { AddTransactionScreen } from '../screens/AddTransactionScreen';

export type TabParamList = {
  Home: undefined;
  Activity: undefined;
  Plan: undefined;
  Add: undefined;
  Savings: undefined;
  Year: undefined;
  Settings: undefined;
};

export type RootStackParamList = {
  Main: undefined;
  /**
   * Opened from a parked (open) charge, the Add sheet is pre-filled from it
   * and saving applies the row against the parked charge (see
   * AddTransactionScreen). All fields optional; plain Add passes nothing.
   */
  AddTransaction:
    | { openItemId?: string; openItemDescription?: string; openItemAmountCents?: number; openItemDate?: string }
    | undefined;
  Labels: undefined;
  Accounts: undefined;
  ReimbursementLog: undefined;
};

export type RootStackNavigation = NativeStackNavigationProp<RootStackParamList>;

const Tab = createBottomTabNavigator<TabParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

/** Round center + button. Tapping opens the Add Transaction modal instead of a tab. */
function AddTabButton(props: BottomTabBarButtonProps) {
  const { tokens } = useTheme();
  const navigation = useNavigation<RootStackNavigation>();
  // The tab bar hands the button an `href` for the Add tab (/Main/Add). On
  // web that turns the Pressable into an <a>, and the browser follows the
  // link after onPress fires — wiping out the modal and landing on Home
  // (the Add tab's component). Drop it: this button only opens the sheet.
  const { href: _href, ...rest } = props as BottomTabBarButtonProps & { href?: string };
  return (
    <View style={styles.addWrap}>
      <PressableScale
        {...rest}
        accessibilityRole="button"
        accessibilityLabel="Add transaction"
        onPress={() => navigation.navigate('AddTransaction')}
        style={[styles.addButton, { backgroundColor: tokens.brand, shadowColor: tokens.brand }]}
      >
        <Ionicons name="add" size={28} color={tokens.brandInk} />
      </PressableScale>
    </View>
  );
}

/**
 * Translucent material (Apple tab/nav bars): content blurs through on web.
 * Native gets the same translucent color without blur until expo-blur lands.
 */
const materialBlur =
  Platform.OS === 'web'
    ? ({ backdropFilter: 'blur(24px) saturate(180%)', WebkitBackdropFilter: 'blur(24px) saturate(180%)' } as object)
    : null;

/** SF-Symbols discipline: filled glyph when selected, outline when not. */
function tabIcon(filled: keyof typeof Ionicons.glyphMap, outline: keyof typeof Ionicons.glyphMap) {
  return ({ color, size, focused }: { color: string; size: number; focused: boolean }) => (
    <Ionicons name={focused ? filled : outline} size={size} color={color} />
  );
}

function MainTabs() {
  const { tokens } = useTheme();
  return (
    <MonthProvider>
      <Tab.Navigator
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: tokens.brand,
          tabBarInactiveTintColor: tokens.ink2,
          // Floating material bar: content scrolls under it and blurs
          // through. Screens pad their scroll content bottom to clear it.
          tabBarStyle: {
            position: 'absolute',
            backgroundColor: tokens.tabBarBg,
            borderTopColor: tokens.line,
            borderTopWidth: hairline,
            height: 64,
            paddingBottom: 8,
            paddingTop: 6,
            ...materialBlur,
          },
          tabBarLabelStyle: { fontSize: 10, fontWeight: '500' },
        }}
      >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{ tabBarIcon: tabIcon('home', 'home-outline') }}
      />
      <Tab.Screen
        name="Activity"
        component={ActivityScreen}
        options={{ tabBarIcon: tabIcon('receipt', 'receipt-outline') }}
      />
      <Tab.Screen
        name="Plan"
        component={PlanScreen}
        options={{ tabBarIcon: tabIcon('options', 'options-outline') }}
      />
      <Tab.Screen
        name="Add"
        component={HomeScreen}
        options={{ tabBarLabel: '', tabBarButton: (props) => <AddTabButton {...props} /> }}
      />
      <Tab.Screen
        name="Savings"
        component={SavingsScreen}
        options={{ tabBarIcon: tabIcon('wallet', 'wallet-outline') }}
      />
      <Tab.Screen
        name="Year"
        component={YearScreen}
        options={{ tabBarIcon: tabIcon('calendar', 'calendar-outline') }}
      />
      <Tab.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ tabBarIcon: tabIcon('settings', 'settings-outline') }}
      />
      </Tab.Navigator>
    </MonthProvider>
  );
}

export function AppNavigator() {
  const { tokens } = useTheme();
  return (
    <Stack.Navigator
      screenOptions={{
        // Material nav bar: translucent, brand back chevron, headline
        // title — the iOS pattern for pushed/modal screens. (headerStyle's
        // type only admits backgroundColor; the blur rides along for web.)
        headerStyle: {
          backgroundColor: tokens.tabBarBg,
          ...materialBlur,
        } as { backgroundColor: string },
        headerTintColor: tokens.brand,
        headerTitleStyle: { ...type.headline, color: tokens.ink },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: tokens.bg },
      }}
    >
      <Stack.Screen name="Main" component={MainTabs} options={{ headerShown: false }} />
      <Stack.Screen
        name="AddTransaction"
        component={AddTransactionScreen}
        options={{ presentation: 'modal', title: 'Add transaction' }}
      />
      <Stack.Screen name="Labels" component={LabelsScreen} options={{ title: 'Chart of accounts' }} />
      <Stack.Screen name="Accounts" component={AccountsScreen} options={{ title: 'Accounts & statement names' }} />
      <Stack.Screen
        name="ReimbursementLog"
        component={ReimbursementLogScreen}
        options={{ title: 'Reimbursement Log' }}
      />
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  addButton: {
    alignItems: 'center',
    borderRadius: 28,
    height: 56,
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 6,
    width: 56,
  },
  addWrap: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'flex-start',
    marginTop: -18,
  },
});
