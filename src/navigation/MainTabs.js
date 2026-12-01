
import React, {
  useState,
  useCallback,
  useRef,
  useEffect,
} from 'react';

import {
  createBottomTabNavigator,
} from '@react-navigation/bottom-tabs';

import {
  createNativeStackNavigator,
} from '@react-navigation/native-stack';

import {
  useFocusEffect,
} from '@react-navigation/native';

import CustomTabBar from '../components/CustomTabBar';

import HomeScreen from '../screens/HomeScreen';
import TranslateScreen from '../screens/TranslateScreen';
import TextToSignScreen from '../screens/TextToSignScreen';
import SignDemonstrationScreen from '../screens/SignDemonstrationScreen';
import HistoryScreen from '../screens/HistoryScreen';
import FavoritesScreen from '../screens/FavoritesScreen';
import ProfileScreen from '../screens/ProfileScreen';
import EditProfileScreen from '../screens/EditProfileScreen';
import SettingsScreen from '../screens/SettingsScreen';

import { useAppTheme } from '../context/ThemeContext';

const Tab = createBottomTabNavigator();
const HistoryStack = createNativeStackNavigator();
const ProfileStack = createNativeStackNavigator();

function TranslateFlow({ route, navigation }) {
  const [currentScreen, setCurrentScreen] = useState('signToText');
  const [selectedSign, setSelectedSign] = useState('Thank you');

  // Changing this key forces TranslateScreen to remount.
  const [translateScreenKey, setTranslateScreenKey] = useState(0);

  const routeParamsRef = useRef(route.params);
  routeParamsRef.current = route.params;

  // Reset Translate whenever its navbar tab is tapped.
  useEffect(() => {
    const parentNavigation = navigation.getParent();

    const unsubscribe = parentNavigation?.addListener(
      'tabPress',
      () => {
        setCurrentScreen('signToText');
        setTranslateScreenKey((previous) => previous + 1);
      }
    );

    return unsubscribe;
  }, [navigation]);

  // Handle requests to open Text to Sign.
  useFocusEffect(
    useCallback(() => {
      if (routeParamsRef.current?.openTextToSign === true) {
        setCurrentScreen('textToSign');

        navigation.setParams({
          openTextToSign: false,
        });
      } else {
        setCurrentScreen('signToText');
      }
    }, [navigation])
  );

  if (currentScreen === 'demonstration') {
    return (
      <SignDemonstrationScreen
        onBack={() => setCurrentScreen('textToSign')}
        initialSign={selectedSign}
      />
    );
  }

  if (currentScreen === 'textToSign') {
    return (
      <TextToSignScreen
        onBack={() => navigation.navigate('Home')}
        onShowSigns={(phrase) => {
          setSelectedSign(phrase);
          setCurrentScreen('demonstration');
        }}
      />
    );
  }

  return (
    <TranslateScreen
      key={translateScreenKey}
      onBack={() => navigation.navigate('Home')}
    />
  );
}

function HistoryFlow() {
  return (
    <HistoryStack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: {
          backgroundColor: '#F8F6EF',
        },
      }}
    >
      <HistoryStack.Screen
        name="HistoryMain"
        component={HistoryScreen}
      />

      <HistoryStack.Screen
        name="Favorites"
        component={FavoritesScreen}
      />
    </HistoryStack.Navigator>
  );
}

function ProfileFlow() {
  return (
    <ProfileStack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: {
          backgroundColor: '#F8F6EF',
        },
      }}
    >
      <ProfileStack.Screen
        name="ProfileMain"
        component={ProfileScreen}
      />

      <ProfileStack.Screen
        name="EditProfile"
        component={EditProfileScreen}
      />

      <ProfileStack.Screen
        name="Settings"
        component={SettingsScreen}
      />
    </ProfileStack.Navigator>
  );
}

export default function MainTabs() {
  const { colors } = useAppTheme();

  return (
    <Tab.Navigator
      initialRouteName="Home"
      tabBar={(props) => <CustomTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: {
          backgroundColor: colors.ivory,
        },
      }}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
      />

      <Tab.Screen
        name="Translate"
        component={TranslateFlow}
      />

      <Tab.Screen
        name="History"
        component={HistoryFlow}
        listeners={({ navigation }) => ({
          tabPress: () => {
            navigation.navigate('History', {
              screen: 'HistoryMain',
            });
          },
        })}
      />

      <Tab.Screen
        name="Profile"
        component={ProfileFlow}
        listeners={({ navigation }) => ({
          tabPress: () => {
            navigation.navigate('Profile', {
              screen: 'ProfileMain',
            });
          },
        })}
      />
    </Tab.Navigator>
  );
}
